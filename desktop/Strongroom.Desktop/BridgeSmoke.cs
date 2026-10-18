using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace Strongroom.Desktop;

internal static class BridgeSmoke
{
    private const string Origin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
    private const int SmokePort = BridgeServer.Port + 1;

    public static async Task<int> Run()
    {
        try
        {
            var folder = Path.Combine(Path.GetTempPath(), "StrongroomBridgeSmoke", Guid.NewGuid().ToString("N"));
            using var bridge = new BridgeServer(folder, SmokePort);
            bridge.Start();
            using var http = new HttpClient();

            var missingOrigin = await PairAsync(http, bridge.PairingCode, null);
            if (missingOrigin.StatusCode != HttpStatusCode.Forbidden) throw new Exception("Origin check failed.");

            var preflight = new HttpRequestMessage(HttpMethod.Options, $"http://127.0.0.1:{SmokePort}/pair");
            preflight.Headers.TryAddWithoutValidation("Origin", Origin);
            var preflightResponse = await http.SendAsync(preflight);
            if (preflightResponse.StatusCode != HttpStatusCode.NoContent ||
                !preflightResponse.Headers.TryGetValues("Access-Control-Allow-Origin", out var allowed) ||
                allowed.Single() != Origin) throw new Exception("Extension preflight failed.");

            using var healthRequest = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{SmokePort}/health");
            healthRequest.Headers.TryAddWithoutValidation("Origin", Origin);
            var health = await http.SendAsync(healthRequest);
            if (health.StatusCode != HttpStatusCode.OK ||
                !health.Headers.TryGetValues("Access-Control-Allow-Origin", out var healthAllowed) ||
                healthAllowed.Single() != Origin) throw new Exception("Extension health check failed.");

            var wrongCode = await PairAsync(http, "000000", Origin);
            if (wrongCode.StatusCode != HttpStatusCode.Unauthorized) throw new Exception("Wrong code was accepted.");

            var paired = await PairAsync(http, bridge.PairingCode, Origin);
            if (paired.StatusCode != HttpStatusCode.OK) throw new Exception("Pairing failed.");
            using var pairBody = JsonDocument.Parse(await paired.Content.ReadAsStringAsync());
            var token = pairBody.RootElement.GetProperty("token").GetString();

            var oldCode = bridge.PairingCode;
            var newCode = bridge.RegeneratePairingCode();
            if (oldCode == newCode) throw new Exception("Code did not change.");
            if ((await PairAsync(http, oldCode, Origin)).StatusCode != HttpStatusCode.Unauthorized)
                throw new Exception("Old pairing code still worked.");
            if ((await PairAsync(http, newCode, Origin)).StatusCode != HttpStatusCode.OK)
                throw new Exception("New pairing code failed.");

            string? approvalId = null;
            bridge.PairApprovalRequested += (id, _) => approvalId = id;
            using var approvalRequest = new HttpRequestMessage(HttpMethod.Post, $"http://127.0.0.1:{SmokePort}/pair-request");
            approvalRequest.Headers.TryAddWithoutValidation("Origin", Origin);
            var requested = await http.SendAsync(approvalRequest);
            if (requested.StatusCode != HttpStatusCode.OK) throw new Exception("Approval request failed.");
            using var approvalBody = JsonDocument.Parse(await requested.Content.ReadAsStringAsync());
            var id = approvalBody.RootElement.GetProperty("id").GetString()!;
            if (id != approvalId) throw new Exception("Approval event did not fire.");
            using var pendingRequest = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{SmokePort}/pair-result/{id}");
            pendingRequest.Headers.TryAddWithoutValidation("Origin", Origin);
            var pending = await http.SendAsync(pendingRequest);
            if (!(await pending.Content.ReadAsStringAsync()).Contains("pending")) throw new Exception("Approval did not wait.");
            bridge.ResolvePairRequest(id, true);
            using var approvedRequest = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{SmokePort}/pair-result/{id}");
            approvedRequest.Headers.TryAddWithoutValidation("Origin", Origin);
            var approved = await http.SendAsync(approvedRequest);
            using var approvedBody = JsonDocument.Parse(await approved.Content.ReadAsStringAsync());
            if (approvedBody.RootElement.GetProperty("token").GetString() != token)
                throw new Exception("Approved extension did not receive its token.");

            using var socket = new ClientWebSocket();
            socket.Options.SetRequestHeader("Origin", Origin);
            await socket.ConnectAsync(new Uri($"ws://127.0.0.1:{SmokePort}/bridge?token={token}"), CancellationToken.None);
            var message = await ReceiveAsync(socket);
            if (!message.Contains("need-state")) throw new Exception("Initial bridge message was missing.");

            var state = "{\"commissioned\":true,\"subjects\":[],\"categories\":[],\"browserSettings\":{},\"session\":null}";
            var payload = Encoding.UTF8.GetBytes($"{{\"type\":\"state\",\"state\":{state}}}");
            await socket.SendAsync(payload, WebSocketMessageType.Text, true, CancellationToken.None);
            if (!(await ReceiveAsync(socket)).Contains("\"type\":\"state\""))
                throw new Exception("State broadcast was missing.");
            if (bridge.StateJson != state) throw new Exception("State was not saved.");

            var cloudKey = new string('A', 44);
            bridge.CloudProfileRequested += (id, url, key) =>
            {
                if (url != "https://strongroom-community.mr-sharmaji-personal.workers.dev" || key != cloudKey)
                    throw new Exception("Cloud request was changed in transit.");
                bridge.CompleteCloudProfile(id, true);
            };
            var cloudMessage = JsonSerializer.Serialize(new
            {
                type = "cloud-profile-request", requestId = "bridge-smoke-profile",
                siteUrl = "https://strongroom-community.mr-sharmaji-personal.workers.dev", deviceKey = cloudKey
            });
            await socket.SendAsync(Encoding.UTF8.GetBytes(cloudMessage), WebSocketMessageType.Text, true, CancellationToken.None);
            if (!(await ReceiveAsync(socket)).Contains("\"accepted\":true"))
                throw new Exception("Cloud profile approval did not return to the extension.");

            await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", CancellationToken.None);
            var active = JsonSerializer.Serialize(new
            {
                commissioned = true,
                subjects = Array.Empty<object>(),
                categories = Array.Empty<object>(),
                browserSettings = new { },
                session = new { endsAt = DateTimeOffset.UtcNow.AddMinutes(5).ToUnixTimeMilliseconds(), status = "SEALED" }
            });
            bridge.SaveState(active);
            bridge.SaveState(state, remote: true);
            if (bridge.StateJson != active) throw new Exception("A browser client could cancel an active desktop seal.");
            return 0;
        }
        catch (Exception error)
        {
            File.WriteAllText(Path.Combine(Path.GetTempPath(), "StrongroomBridgeSmoke-error.txt"), error.ToString());
            return 1;
        }
    }

    private static async Task<HttpResponseMessage> PairAsync(HttpClient http, string code, string? origin)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"http://127.0.0.1:{SmokePort}/pair")
        {
            Content = new StringContent(JsonSerializer.Serialize(new { code }), Encoding.UTF8, "application/json")
        };
        if (origin is not null) request.Headers.TryAddWithoutValidation("Origin", origin);
        return await http.SendAsync(request);
    }

    private static async Task<string> ReceiveAsync(ClientWebSocket socket)
    {
        var buffer = new byte[4096];
        var result = await socket.ReceiveAsync(buffer, new CancellationTokenSource(TimeSpan.FromSeconds(5)).Token);
        return Encoding.UTF8.GetString(buffer, 0, result.Count);
    }
}
