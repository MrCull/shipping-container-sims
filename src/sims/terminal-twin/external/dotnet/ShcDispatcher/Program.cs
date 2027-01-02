using System.Text.Json;
using ShcDispatcher;

// dotnet run -- --check <folder>: read the contract's example files and stop.
if (args is ["--check", var folder]) return await ExampleCheck.Run(folder);

var builder = WebApplication.CreateBuilder(args);
if (builder.Configuration["urls"] is null) builder.WebHost.UseUrls("http://127.0.0.1:5188");
builder.Logging.SetMinimumLevel(LogLevel.Warning);

// For trying out failures: --delay-ms 3000 --delay-every 5 makes every fifth question wait.
var delayMs = builder.Configuration.GetValue("delay-ms", 0);
var delayEvery = Math.Max(1, builder.Configuration.GetValue("delay-every", 1));
var asked = 0;

var book = new AnswerBook(async request =>
{
    if (delayMs > 0 && Interlocked.Increment(ref asked) % delayEvery == 0) await Task.Delay(delayMs);
    return new DispatchReply
    {
        SchemaVersion = Contract.Version,
        RunId = request.RunId,
        BranchId = request.BranchId,
        CorrelationId = request.CorrelationId,
        Reply = NearestJob.Choose(request.Request),
    };
});

var app = builder.Build();
app.MapPost(Contract.Path, async (HttpRequest http) =>
{
    JsonElement body;
    DispatchRequest request;
    try
    {
        // kept as it came, to compare a repeated question with
        body = await JsonSerializer.DeserializeAsync<JsonElement>(http.Body, Contract.Json, http.HttpContext.RequestAborted);
        request = body.Deserialize<DispatchRequest>(Contract.Json) ?? throw new JsonException("the body is null");
    }
    catch (JsonException e)
    {
        return Results.Json(new { error = e.Message }, statusCode: StatusCodes.Status400BadRequest);
    }
    if (request.Problem() is { } problem) return Results.Json(new { error = problem }, statusCode: StatusCodes.Status400BadRequest);
    return await book.Answer(request, body) is { } reply
        ? Results.Json(reply, Contract.Json)
        : Results.Json(new { error = "this identity was used for another question" }, statusCode: StatusCodes.Status409Conflict);
});
app.MapGet("/", () => Results.Json(new { service = "nearest-job", computed = book.Computed }));

await app.StartAsync();
Console.WriteLine($"Nearest-job dispatcher on {string.Join(", ", app.Urls)}{Contract.Path}. Ctrl+C stops it.");
await app.WaitForShutdownAsync();
return 0;
