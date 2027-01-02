using System.Collections.Concurrent;
using System.Text.Json;

namespace ShcDispatcher;

/// <summary>The decision itself. Put your own rule here.</summary>
public static class NearestJob
{
    /// <summary>Nearest by route, then longest ready, then job ID by character code: the twin's own nearest-job.</summary>
    public static Decision Choose(Question question) => new()
    {
        JobId = question.Jobs
            .OrderBy(j => j.DistanceM)
            .ThenBy(j => j.ReadyAt)
            .ThenBy(j => j.JobId, StringComparer.Ordinal)
            .FirstOrDefault()?.JobId,
    };
}

/// <summary>
/// Answers each question once. The same question again, also at the same moment, gets the same answer without a second
/// computation. The same identity with another body is a mistake of the caller. Kept in memory until the service stops.
/// </summary>
public sealed class AnswerBook(Func<DispatchRequest, Task<DispatchReply>> answer)
{
    private sealed record Entry(JsonElement Body, Lazy<Task<DispatchReply>> Reply);

    private readonly ConcurrentDictionary<(string Run, string Branch, string Correlation), Entry> entries = new();

    private int computed;
    public int Computed => computed;

    /// <summary>Null when this identity was used for another question.</summary>
    public async Task<DispatchReply?> Answer(DispatchRequest request, JsonElement body)
    {
        var key = (request.RunId, request.BranchId, request.CorrelationId);
        var entry = entries.GetOrAdd(key, _ => new Entry(body, new Lazy<Task<DispatchReply>>(() =>
        {
            Interlocked.Increment(ref computed);
            return answer(request);
        })));
        // the order of keys does not count; the order in a list does, and so does null against left out
        if (!JsonElement.DeepEquals(entry.Body, body)) return null;
        try
        {
            return await entry.Reply.Value;
        }
        catch
        {
            // a failure is not an answer: the next request with this identity computes again
            entries.TryRemove(KeyValuePair.Create(key, entry));
            throw;
        }
    }
}
