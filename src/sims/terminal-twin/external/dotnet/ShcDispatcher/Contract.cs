using System.Text.Json;
using System.Text.Json.Serialization;

namespace ShcDispatcher;

// The messages of POST /v1/shc-dispatch, contract version 1. The schemas are in external/schema/.
// "required" makes a missing field an error. A field that may be left out is nullable here, and NotNullWhenPresent
// refuses an explicit null for it, because the contract tells "left out" from "null".

public sealed record DispatchRequest
{
    public required int SchemaVersion { get; init; }
    public required string RunId { get; init; }
    public required string BranchId { get; init; }
    public required string CorrelationId { get; init; }
    public required string DecisionPoint { get; init; }
    public required int DecisionVersion { get; init; }
    public required double SimTimeS { get; init; }
    public required RequestOrder Order { get; init; }
    public required Question Request { get; init; }

    /// <summary>What the types cannot say. Null when the message is fine.</summary>
    public string? Problem() =>
        SchemaVersion != Contract.Version ? "$.schemaVersion is not supported"
        : DecisionPoint != "shcDispatch" || DecisionVersion != 2 ? "this decision is not supported"
        : RunId == "" || BranchId == "" || CorrelationId == "" ? "the identity must not be empty"
        : null;
}

public sealed record RequestOrder(int Batch, int Index, int RequestSeq);

public sealed record Question
{
    public required string ShcId { get; init; }
    public required string NodeId { get; init; }
    public required double X { get; init; }
    public required double Z { get; init; }
    [JsonConverter(typeof(NotNullWhenPresent<string>))] public string? LastJobKind { get; init; }
    public required IReadOnlyList<Job> Jobs { get; init; }
    public required IReadOnlyList<Pad> WtpPads { get; init; }
}

public sealed record Job
{
    public required string JobId { get; init; }
    public required string ContainerId { get; init; }
    public required string GroundPositionId { get; init; }
    public required string StsId { get; init; }
    public required double ReadyAt { get; init; }
    public required double X { get; init; }
    public required double Z { get; init; }
    public required double DistanceM { get; init; }
    [JsonConverter(typeof(NotNullWhenPresent<string>))] public string? Kind { get; init; }
    [JsonConverter(typeof(NotNullWhenPresent<string>))] public string? PadId { get; init; }
    [JsonConverter(typeof(NotNullWhenPresent<Twin>))] public Twin? Twin { get; init; }
}

public sealed record Twin(string JobId, string ContainerId);

public sealed record Pad
{
    public required string Id { get; init; }
    public required string BlockId { get; init; }
    public required double X { get; init; }
    public required double Z { get; init; }
    public required string? OccupiedBy { get; init; }
    public required string? ClaimedBy { get; init; }
}

public sealed record DispatchReply
{
    public required int SchemaVersion { get; init; }
    public required string RunId { get; init; }
    public required string BranchId { get; init; }
    public required string CorrelationId { get; init; }
    public required Decision Reply { get; init; }

    /// <summary>What the types cannot say. Null when the answer is fine for this question.</summary>
    public string? Problem(DispatchRequest asked)
    {
        if (SchemaVersion != Contract.Version) return "$.schemaVersion is not supported";
        if (RunId != asked.RunId || BranchId != asked.BranchId || CorrelationId != asked.CorrelationId) return "the identity is not that of the request";
        if (Reply.JobId is null) return Reply.TwinCarry is null ? null : "a decline takes no twinCarry";
        var job = asked.Request.Jobs.FirstOrDefault(j => j.JobId == Reply.JobId);
        if (job is null) return "the job is not on offer";
        return Reply.TwinCarry == true && job.Twin is null ? "the job is offered without a second box" : null;
    }
}

public sealed record Decision
{
    /// <summary>The job to take. Null declines, and is written out: leaving it away is an error.</summary>
    public required string? JobId { get; init; }

    /// <summary>Left out: take the pair if one is offered. False: the named box alone.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    [JsonConverter(typeof(NotNullWhenPresent<bool?>))]
    public bool? TwinCarry { get; init; }
}

public static class Contract
{
    public const int Version = 1;
    public const string Path = "/v1/shc-dispatch";

    public static readonly JsonSerializerOptions Json = Configure(new JsonSerializerOptions(JsonSerializerDefaults.Web));

    public static JsonSerializerOptions Configure(JsonSerializerOptions options)
    {
        options.NumberHandling = JsonNumberHandling.Strict; // the web defaults also read "1" as a number
        options.PropertyNameCaseInsensitive = false;
        options.RespectNullableAnnotations = true;
        options.RespectRequiredConstructorParameters = true;
        options.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
        return options;
    }
}

/// <summary>Reads a field that may be left out but may not be null.</summary>
public sealed class NotNullWhenPresent<T> : JsonConverter<T>
{
    public override bool HandleNull => true;

    public override T? Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) =>
        reader.TokenType == JsonTokenType.Null
            ? throw new JsonException("must be left out, not null")
            : JsonSerializer.Deserialize<T>(ref reader, options);

    public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions options) =>
        JsonSerializer.Serialize(writer, value, options);
}
