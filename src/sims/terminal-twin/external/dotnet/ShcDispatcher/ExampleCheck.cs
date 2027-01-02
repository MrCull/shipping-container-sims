using System.Text.Json;

namespace ShcDispatcher;

/// <summary>Reads external/examples/messages.json, which the TypeScript tests read too: both sides must agree on every example.</summary>
public static class ExampleCheck
{
    private sealed record Example(string Name, bool Valid, JsonElement Message, string? For = null);

    private sealed record Choice(string Name, string? JobId, JsonElement Request);

    private sealed record Examples(IReadOnlyList<Example> Requests, IReadOnlyList<Example> Replies, IReadOnlyList<Choice> NearestJob);

    public static int Run(string folder)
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
        Console.WriteLine(wrong == 0 ? "All examples as expected." : $"{wrong} examples are not as expected.");
        return wrong == 0 ? 0 : 1;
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
