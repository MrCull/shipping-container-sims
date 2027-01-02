using System.Text.Json;
using System.Text.Json.Nodes;

namespace ShcDispatcher;

/// <summary>Reads external/examples/messages.json, which the TypeScript tests read too: both sides must agree on every example.</summary>
public static class ExampleCheck
{
    private sealed record Example(string Name, bool Valid, JsonElement Message, string? For = null);

    private sealed record Choice(string Name, string? JobId, JsonElement Request);

    private sealed record Examples(IReadOnlyList<Example> Requests, IReadOnlyList<Example> Replies, IReadOnlyList<Choice> NearestJob);

    public static async Task<int> Run(string folder)
    {
        var examples = JsonSerializer.Deserialize<Examples>(File.ReadAllText(Path.Combine(folder, "messages.json")), JsonSerializerOptions.Web)!;
        var wrong = 0;
        void Check(Example example, string kind, Func<string?> problem)
        {
            string? found;
            try { found = problem(); }
            catch (JsonException e) { found = e.Message; }
            var ok = found is null == example.Valid;
            if (!ok) wrong++;
            Console.WriteLine($"{(ok ? "ok   " : "WRONG")} {kind} {example.Name}: {found ?? "accepted"}");
        }
        foreach (var example in examples.Requests)
            Check(example, "request", () => RoundTrip<DispatchRequest>(example.Message, out var request) ?? request.Problem());
        foreach (var example in examples.Replies)
        {
            var asked = examples.Requests.Single(r => r.Name == example.For).Message.Deserialize<DispatchRequest>(Contract.Json)!;
            Check(example, "reply", () => RoundTrip<DispatchReply>(example.Message, out var reply) ?? (reply.Reply.JobId == "" ? "the job must not be empty" : reply.Problem(asked)));
        }
        foreach (var example in examples.NearestJob)
        {
            var chosen = NearestJob.Choose(example.Request.Deserialize<Question>(Contract.Json)!).JobId;
            if (chosen != example.JobId) wrong++;
            Console.WriteLine($"{(chosen == example.JobId ? "ok   " : "WRONG")} nearest-job {example.Name}: {chosen ?? "null"}");
        }
        void Expect(bool ok, string what)
        {
            if (!ok) wrong++;
            Console.WriteLine($"{(ok ? "ok   " : "WRONG")} {what}");
        }
        var body = examples.Requests[0].Message;
        var question = body.Deserialize<DispatchRequest>(Contract.Json)!;
        var started = new TaskCompletionSource();
        var book = new AnswerBook(async asked =>
        {
            await started.Task;
            return new DispatchReply { SchemaVersion = Contract.Version, RunId = asked.RunId, BranchId = asked.BranchId, CorrelationId = asked.CorrelationId, Reply = NearestJob.Choose(asked.Request) };
        });
        var (first, second) = (Task.Run(() => book.Answer(question, body)), Task.Run(() => book.Answer(question, Reversed(body))));
        started.SetResult();
        Expect(await first is not null && await first == await second && book.Computed == 1, "the same question twice at once: one computation, one answer");
        Expect(await book.Answer(question, Changed(body)) is null, "another list of jobs under the same name: refused");
        var branch = question with { BranchId = "b" };
        Expect(await book.Answer(branch, JsonSerializer.SerializeToElement(branch, Contract.Json)) is not null && book.Computed == 2, "the same question for another branch: its own answer");
        var tries = 0;
        var shaky = new AnswerBook(asked => ++tries == 1
            ? Task.FromException<DispatchReply>(new InvalidOperationException("first try"))
            : Task.FromResult(new DispatchReply { SchemaVersion = Contract.Version, RunId = asked.RunId, BranchId = asked.BranchId, CorrelationId = asked.CorrelationId, Reply = NearestJob.Choose(asked.Request) }));
        var threw = false;
        try { await shaky.Answer(question, body); } catch (InvalidOperationException) { threw = true; }
        Expect(threw && await shaky.Answer(question, body) is not null, "a rule that failed once: asked again, not remembered");
        Console.WriteLine(wrong == 0 ? "All examples as expected." : $"{wrong} examples are not as expected.");
        return wrong == 0 ? 0 : 1;
    }

    /// <summary>The same object with its keys the other way round.</summary>
    private static JsonElement Reversed(JsonElement message) =>
        JsonSerializer.SerializeToElement(message.EnumerateObject().Reverse().ToDictionary(p => p.Name, p => p.Value));

    private static JsonElement Changed(JsonElement message)
    {
        var node = JsonNode.Parse(message.GetRawText())!;
        node["request"]!["jobs"]!.AsArray().RemoveAt(0);
        return JsonSerializer.SerializeToElement(node);
    }

    /// <summary>A message that is read must be written again as it was: a null that matters is kept, and nothing is added.</summary>
    private static string? RoundTrip<T>(JsonElement message, out T value)
    {
        value = message.Deserialize<T>(Contract.Json)!;
        if (value is null) return "is null";
        if (value is not DispatchReply) return null;
        return JsonElement.DeepEquals(message, JsonSerializer.SerializeToElement(value, Contract.Json)) ? null : "is written in another way than it was read";
    }
}
