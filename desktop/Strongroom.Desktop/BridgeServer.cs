using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace Strongroom.Desktop;

internal sealed class BridgeServer : IDisposable
{
    public const int Port = 35327;
    private const int MaxMessageBytes = 2_000_000;
    private readonly string _dataFolder;
    private readonly int _port;
    private readonly object _stateLock = new();
    private readonly ConcurrentDictionary<Guid, Client> _clients = new();
    private WebApplication? _app;
    private string? _stateJson;
    private string? _statsJson;
    private int _failedPairAttempts;
    private DateTime _pairWindowStarted = DateTime.UtcNow;
    private string _pairingCode = NewPairingCode();
    private readonly Dictionary<string, PendingPair> _pendingPairs = new();
    private readonly Dictionary<string, Client> _pendingProfiles = new();

    public string PairingCode { get { lock (_stateLock) return _pairingCode; } }
    public string Token { get; }
    public string? StateJson { get { lock (_stateLock) return _stateJson; } }
    public string? StatsJson { get { lock (_stateLock) return _statsJson; } }
    public bool IsConnected => !_clients.IsEmpty;
    public bool IsRunning => _app is not null;
    public event Action<string>? RemoteStateReceived;
    public event Action<string>? StateChanged;
    public event Action<string>? StatsReceived;
    public event Action<bool>? ConnectionChanged;
    public event Action<string, string>? PairApprovalRequested;
    public event Action<string, string, string>? CloudProfileRequested;

    public void CompleteCloudProfile(string requestId, bool accepted)
    {
        Client? client;
        lock (_stateLock)
        {
            _pendingProfiles.TryGetValue(requestId, out client);
            _pendingProfiles.Remove(requestId);
        }
        if (client is not null)
            _ = SendCloudResultAsync(client, requestId, accepted);
    }

    private static async Task SendCloudResultAsync(Client client, string requestId, bool accepted)
    {
        try { await client.SendAsync(JsonSerializer.Serialize(new { type = "cloud-profile-result", requestId, accepted }), CancellationToken.None); }
        catch (WebSocketException) { }
        catch (ObjectDisposedException) { }
    }

    private static string NewPairingCode() => RandomNumberGenerator.GetInt32(100000, 1000000).ToString();

    public string RegeneratePairingCode()
    {
        lock (_stateLock)
        {
            string next;
            do { next = NewPairingCode(); } while (next == _pairingCode);
            _pairingCode = next;
            _failedPairAttempts = 0;
            return _pairingCode;
        }
    }

    public void ResolvePairRequest(string id, bool approved)
    {
        lock (_stateLock)
        {
            if (_pendingPairs.TryGetValue(id, out var pending) && pending.ExpiresAt > DateTime.UtcNow)
                _pendingPairs[id] = pending with { Approved = approved };
        }
    }

    public BridgeServer(string? dataFolder = null, int port = Port)
    {
        _dataFolder = dataFolder ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Strongroom");
        _port = port;
        Directory.CreateDirectory(_dataFolder);
        _stateJson = ReadJsonFile("state.json");
        _statsJson = ReadJsonFile("stats.json");
        var tokenPath = Path.Combine(_dataFolder, "bridge-token.txt");
        Token = File.Exists(tokenPath) ? File.ReadAllText(tokenPath).Trim() : Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        if (!File.Exists(tokenPath)) File.WriteAllText(tokenPath, Token);
    }

    private string? ReadJsonFile(string name)
    {
        try
        {
            var text = File.ReadAllText(Path.Combine(_dataFolder, name));
            using var _ = JsonDocument.Parse(text);
            return text;
        }
        catch { return null; }
    }

    public void Start()
    {
        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls($"http://127.0.0.1:{_port}");
        var app = builder.Build();
        app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });
        app.MapMethods("/pair", ["OPTIONS"], context =>
        {
            if (!IsExtensionOrigin(context)) { context.Response.StatusCode = 403; return Task.CompletedTask; }
            AddExtensionCors(context);
            context.Response.Headers.AccessControlAllowMethods = "POST, OPTIONS";
            context.Response.Headers.AccessControlAllowHeaders = "content-type";
            context.Response.StatusCode = 204;
            return Task.CompletedTask;
        });
        app.MapPost("/pair", PairAsync);
        app.MapMethods("/pair-request", ["OPTIONS"], PairOptionsAsync);
        app.MapPost("/pair-request", RequestPairAsync);
        app.MapGet("/pair-result/{id}", PairResultAsync);
        app.MapGet("/health", context =>
        {
            if (!IsExtensionOrigin(context)) { context.Response.StatusCode = 403; return Task.CompletedTask; }
            AddExtensionCors(context);
            return context.Response.WriteAsJsonAsync(new { status = "ready", version = "0.2.3" });
        });
        app.MapGet("/strongroom.pac", context =>
        {
            context.Response.Headers.CacheControl = "no-store, max-age=0";
            context.Response.ContentType = "application/x-ns-proxy-autoconfig";
            return context.Response.WriteAsync(WindowsWebsiteGuard.BuildPac(StateJson));
        });
        app.Map("/bridge", BridgeAsync);
        app.StartAsync().GetAwaiter().GetResult();
        _app = app;
    }

    private async Task PairAsync(HttpContext context)
    {
        if (!IsExtensionOrigin(context) || context.Request.ContentLength is > 65536)
        {
            context.Response.StatusCode = 403;
            return;
        }
        AddExtensionCors(context);
        PairRequest? request;
        try { request = await context.Request.ReadFromJsonAsync<PairRequest>(); }
        catch { context.Response.StatusCode = 400; return; }
        if (request is null) { context.Response.StatusCode = 400; return; }
        lock (_stateLock)
        {
            if (DateTime.UtcNow - _pairWindowStarted > TimeSpan.FromMinutes(1))
            {
                _pairWindowStarted = DateTime.UtcNow;
                _failedPairAttempts = 0;
            }
            if (_failedPairAttempts >= 8) { context.Response.StatusCode = 429; return; }
            if (!FixedEquals(request.Code, _pairingCode))
            {
                _failedPairAttempts++;
                context.Response.StatusCode = 401;
                return;
            }
            _failedPairAttempts = 0;
        }
        if (request.State is JsonElement candidate && candidate.ValueKind == JsonValueKind.Object)
        {
            var candidateJson = candidate.GetRawText();
            if (IsValidState(candidateJson) && !IsCommissioned(StateJson) && IsCommissioned(candidateJson))
                SaveState(candidateJson, remote: true);
        }
        await context.Response.WriteAsJsonAsync(new { token = Token });
    }

    private static Task PairOptionsAsync(HttpContext context)
    {
        if (!IsExtensionOrigin(context)) { context.Response.StatusCode = 403; return Task.CompletedTask; }
        AddExtensionCors(context);
        context.Response.Headers.AccessControlAllowMethods = "POST, OPTIONS";
        context.Response.Headers.AccessControlAllowHeaders = "content-type";
        context.Response.StatusCode = 204;
        return Task.CompletedTask;
    }

    private async Task RequestPairAsync(HttpContext context)
    {
        if (!IsExtensionOrigin(context)) { context.Response.StatusCode = 403; return; }
        AddExtensionCors(context);
        var origin = context.Request.Headers.Origin.ToString();
        string id;
        lock (_stateLock)
        {
            foreach (var old in _pendingPairs.Where(item => item.Value.ExpiresAt <= DateTime.UtcNow).Select(item => item.Key).ToArray())
                _pendingPairs.Remove(old);
            if (_pendingPairs.Count >= 3) { context.Response.StatusCode = 429; return; }
            id = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
            _pendingPairs[id] = new PendingPair(origin, DateTime.UtcNow.AddMinutes(2), null);
        }
        PairApprovalRequested?.Invoke(id, origin);
        await context.Response.WriteAsJsonAsync(new { id });
    }

    private async Task PairResultAsync(HttpContext context)
    {
        if (!IsExtensionOrigin(context)) { context.Response.StatusCode = 403; return; }
        AddExtensionCors(context);
        var id = context.Request.RouteValues["id"]?.ToString() ?? "";
        var origin = context.Request.Headers.Origin.ToString();
        PendingPair? pending;
        lock (_stateLock)
        {
            _pendingPairs.TryGetValue(id, out pending);
            if (pending is not null && pending.Origin == origin && pending.Approved is not null) _pendingPairs.Remove(id);
        }
        if (pending is null || pending.ExpiresAt <= DateTime.UtcNow || pending.Origin != origin)
        { context.Response.StatusCode = 404; return; }
        if (pending.Approved == false) { context.Response.StatusCode = 403; return; }
        if (pending.Approved is null) { await context.Response.WriteAsJsonAsync(new { status = "pending" }); return; }
        await context.Response.WriteAsJsonAsync(new { status = "approved", token = Token });
    }

    private async Task BridgeAsync(HttpContext context)
    {
        var token = context.Request.Query["token"].ToString();
        if (!IsExtensionOrigin(context) || !FixedEquals(token, Token) || !context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = 401;
            return;
        }
        using var socket = await context.WebSockets.AcceptWebSocketAsync();
        var client = new Client(socket);
        var id = Guid.NewGuid();
        _clients[id] = client;
        ConnectionChanged?.Invoke(true);
        try
        {
            var current = StateJson;
            if (current is null) await client.SendAsync("{\"type\":\"need-state\"}", context.RequestAborted);
            else await client.SendAsync($"{{\"type\":\"state\",\"state\":{current}}}", context.RequestAborted);
            while (socket.State == WebSocketState.Open && !context.RequestAborted.IsCancellationRequested)
            {
                var message = await ReadMessageAsync(socket, context.RequestAborted);
                if (message is null)
                {
                    if (socket.State == WebSocketState.CloseReceived)
                        await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "done", CancellationToken.None);
                    break;
                }
                using var document = JsonDocument.Parse(message);
                var root = document.RootElement;
                if (!root.TryGetProperty("type", out var type)) continue;
                if (type.GetString() == "state" && root.TryGetProperty("state", out var state))
                    SaveState(state.GetRawText(), remote: true);
                if (type.GetString() == "stats" && root.TryGetProperty("stats", out var stats))
                    SaveStats(stats.GetRawText());
                if (type.GetString() == "cloud-profile-request")
                    RequestCloudProfile(root, client);
                if (type.GetString() == "ping") await client.SendAsync("{\"type\":\"pong\"}", context.RequestAborted);
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        catch (JsonException) { }
        finally
        {
            _clients.TryRemove(id, out _);
            lock (_stateLock)
            {
                foreach (var key in _pendingProfiles.Where(item => ReferenceEquals(item.Value, client)).Select(item => item.Key).ToArray())
                    _pendingProfiles.Remove(key);
            }
            ConnectionChanged?.Invoke(!_clients.IsEmpty);
        }
    }

    private void RequestCloudProfile(JsonElement root, Client client)
    {
        if (!root.TryGetProperty("requestId", out var idValue) || idValue.ValueKind != JsonValueKind.String ||
            !root.TryGetProperty("siteUrl", out var urlValue) || urlValue.ValueKind != JsonValueKind.String ||
            !root.TryGetProperty("deviceKey", out var keyValue) || keyValue.ValueKind != JsonValueKind.String) return;
        var id = idValue.GetString() ?? "";
        var url = urlValue.GetString() ?? "";
        var key = keyValue.GetString() ?? "";
        if (id.Length is < 1 or > 64 || !id.All(character => char.IsAsciiLetterOrDigit(character) || character == '-') ||
            url != "https://strongroom-community.mr-sharmaji-personal.workers.dev" ||
            key.Length is < 40 or > 50 || !key.All(character => char.IsAsciiLetterOrDigit(character) || character is '_' or '-')) return;
        lock (_stateLock)
        {
            if (_pendingProfiles.Count >= 3 || _pendingProfiles.ContainsKey(id)) return;
            _pendingProfiles[id] = client;
        }
        if (CloudProfileRequested is null) CompleteCloudProfile(id, false);
        else CloudProfileRequested.Invoke(id, url, key);
    }

    public void SaveState(string json, bool remote = false)
    {
        if (!IsValidState(json)) return;
        lock (_stateLock)
        {
            if (_stateJson == json) return;
            if (remote && ActiveSession(_stateJson)) return;
            _stateJson = json;
            File.WriteAllText(Path.Combine(_dataFolder, "state.json"), json);
        }
        if (remote) RemoteStateReceived?.Invoke(json);
        StateChanged?.Invoke(json);
        _ = BroadcastAsync($"{{\"type\":\"state\",\"state\":{json}}}");
    }

    private static bool ActiveSession(string? json)
    {
        if (json is null) return false;
        try
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.TryGetProperty("session", out var session) && session.ValueKind == JsonValueKind.Object &&
                session.TryGetProperty("endsAt", out var end) && end.TryGetInt64(out var endsAt) &&
                endsAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
        catch { return false; }
    }

    private void SaveStats(string json)
    {
        if (json.Length > MaxMessageBytes) return;
        try { using var _ = JsonDocument.Parse(json); }
        catch { return; }
        lock (_stateLock)
        {
            if (_statsJson == json) return;
            _statsJson = json;
            File.WriteAllText(Path.Combine(_dataFolder, "stats.json"), json);
        }
        StatsReceived?.Invoke(json);
    }

    public void ClearStats()
    {
        lock (_stateLock)
        {
            _statsJson = null;
            var path = Path.Combine(_dataFolder, "stats.json");
            if (File.Exists(path)) File.Delete(path);
        }
        StatsReceived?.Invoke("{\"byDay\":{},\"sampledAt\":null}");
    }

    private async Task BroadcastAsync(string message)
    {
        await Task.WhenAll(_clients.Values.Select(async client =>
        {
            try { await client.SendAsync(message, CancellationToken.None); }
            catch { /* A disconnected browser will reconnect. */ }
        }));
    }

    private static async Task<string?> ReadMessageAsync(WebSocket socket, CancellationToken cancellationToken)
    {
        var buffer = new byte[16384];
        using var stream = new MemoryStream();
        WebSocketReceiveResult result;
        do
        {
            result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), cancellationToken);
            if (result.MessageType == WebSocketMessageType.Close) return null;
            stream.Write(buffer, 0, result.Count);
            if (stream.Length > MaxMessageBytes) return null;
        } while (!result.EndOfMessage);
        return Encoding.UTF8.GetString(stream.ToArray());
    }

    private static bool IsExtensionOrigin(HttpContext context)
    {
        var origin = context.Request.Headers.Origin.ToString();
        return Uri.TryCreate(origin, UriKind.Absolute, out var uri) &&
            uri.Scheme == "chrome-extension" &&
            uri.Host.Length == 32 &&
            uri.Host.All(character => character is >= 'a' and <= 'p') &&
            uri.AbsolutePath == "/";
    }

    private static void AddExtensionCors(HttpContext context)
    {
        context.Response.Headers.AccessControlAllowOrigin = context.Request.Headers.Origin.ToString();
        context.Response.Headers.Vary = "Origin";
    }

    private static bool FixedEquals(string? one, string? two)
    {
        var first = Encoding.UTF8.GetBytes(one ?? "");
        var second = Encoding.UTF8.GetBytes(two ?? "");
        return first.Length == second.Length && CryptographicOperations.FixedTimeEquals(first, second);
    }

    private static bool IsValidState(string json)
    {
        if (json.Length > MaxMessageBytes) return false;
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            return root.ValueKind == JsonValueKind.Object &&
                root.TryGetProperty("subjects", out var subjects) && subjects.ValueKind == JsonValueKind.Array &&
                root.TryGetProperty("categories", out var categories) && categories.ValueKind == JsonValueKind.Array &&
                root.TryGetProperty("browserSettings", out var settings) && settings.ValueKind == JsonValueKind.Object &&
                root.TryGetProperty("session", out _);
        }
        catch { return false; }
    }

    private static bool IsCommissioned(string? json)
    {
        if (json is null) return false;
        try
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.TryGetProperty("commissioned", out var value) && value.ValueKind == JsonValueKind.True;
        }
        catch { return false; }
    }

    public void Dispose()
    {
        if (_app is not null) _app.DisposeAsync().AsTask().GetAwaiter().GetResult();
    }

    private sealed record PairRequest(string Code, JsonElement? State);
    private sealed record PendingPair(string Origin, DateTime ExpiresAt, bool? Approved);

    private sealed class Client(WebSocket socket)
    {
        private readonly SemaphoreSlim _sendLock = new(1, 1);
        public async Task SendAsync(string message, CancellationToken cancellationToken)
        {
            await _sendLock.WaitAsync(cancellationToken);
            try
            {
                var bytes = Encoding.UTF8.GetBytes(message);
                await socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, cancellationToken);
            }
            finally { _sendLock.Release(); }
        }
    }
}
