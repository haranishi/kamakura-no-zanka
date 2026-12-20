#!/usr/bin/env python3
"""Minimal MCP (streamable HTTP) client for the local Unreal Editor MCP server (127.0.0.1:8000/mcp).
The server has no authentication and is loopback-only, so this only ever talks to localhost.
Usage:
  ue_mcp.py tools                      -> initialize + tools/list
  ue_mcp.py call <tool> '<json args>'  -> initialize + tools/call
"""
import http.client, json, sys

HOST, PORT, PATH = "127.0.0.1", 8000, "/mcp"
TIMEOUT = 120


class Mcp:
    def __init__(self):
        self.sid = None
        self.n = 0
        r = self.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                    "clientInfo": {"name": "zanka-local-client", "version": "0.2"}})
        self.server = r.get("result", {})
        self.notify("notifications/initialized")

    def _post(self, body):
        c = http.client.HTTPConnection(HOST, PORT, timeout=TIMEOUT)
        h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if self.sid:
            h["Mcp-Session-Id"] = self.sid
        c.request("POST", PATH, json.dumps(body), h)
        resp = c.getresponse()
        sid = resp.getheader("Mcp-Session-Id")
        if sid:
            self.sid = sid
        raw = resp.read().decode("utf-8", "replace")
        ctype = resp.getheader("Content-Type", "")
        c.close()
        return resp.status, ctype, raw

    def notify(self, method, params=None):
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            body["params"] = params
        self._post(body)

    def rpc(self, method, params=None):
        self.n += 1
        body = {"jsonrpc": "2.0", "id": self.n, "method": method}
        if params is not None:
            body["params"] = params
        status, ctype, raw = self._post(body)
        if status >= 400:
            raise RuntimeError("HTTP %d: %s" % (status, raw[:300]))
        if "text/event-stream" in ctype:
            out = None
            for line in raw.splitlines():
                if line.startswith("data:"):
                    try:
                        m = json.loads(line[5:].strip())
                    except ValueError:
                        continue
                    if m.get("id") == self.n:
                        out = m
            if out is None:
                raise RuntimeError("no response frame: " + raw[:300])
            return out
        return json.loads(raw)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "tools"
    m = Mcp()
    si = m.server.get("serverInfo", {})
    print("server:", si.get("name"), si.get("version"), "| protocol:", m.server.get("protocolVersion"))
    if cmd == "tools":
        r = m.rpc("tools/list")
        for t in r.get("result", {}).get("tools", []):
            print("-", t.get("name"), "::", (t.get("description") or "")[:140].replace("\n", " "))
    elif cmd == "call":
        args = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}
        r = m.rpc("tools/call", {"name": sys.argv[2], "arguments": args})
        print(json.dumps(r.get("result", r), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
