#!/usr/bin/env python3
import http.server
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

SERVER_URL = os.environ.get("C64WS_SERVER_URL", "http://127.0.0.1:3009").rstrip("/")


class MyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_my_headers()
        http.server.SimpleHTTPRequestHandler.end_headers(self)

    def send_my_headers(self):
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")

    def _is_proxied_path(self) -> bool:
        p = self.path.split("?", 1)[0]
        return p.startswith("/api/") or p.startswith("/tools/") or p in ("/api", "/info", "/build")

    def send_head(self):
        # SimpleHTTPRequestHandler follows symlinks. Check the requested path
        # and its real target before serving files or directory listings.
        translated = os.path.abspath(self.translate_path(self.path))
        app_root = os.path.abspath(os.environ.get("C64WS_APP_ROOT", os.getcwd()))
        workspace_root = os.path.abspath(os.path.join(app_root, os.environ.get("C64WS_WORKSPACES_DIR", "workspaces")))
        decoded_path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        components = decoded_path.replace("\\", "/").split("/")

        def within(candidate, root):
            try:
                return os.path.commonpath((candidate.lower(), root.lower())) == root.lower()
            except ValueError:
                return False

        if (any(part.lower() == ".git" for part in components)
                or within(translated, workspace_root)
                or within(os.path.realpath(translated), os.path.realpath(workspace_root))
                or any(part.lower() == ".git" for part in os.path.relpath(os.path.realpath(translated), os.path.realpath(self.directory)).split(os.sep))):
            self.send_error(404, "File not found")
            return None
        return super().send_head()

    def _proxy_to_backend(self, method: str):
        target = f"{SERVER_URL}{self.path}"
        try:
            if self.headers.get("Transfer-Encoding"):
                raise ValueError("unsupported transfer encoding")
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length < 0 or length > 8 * 1024 * 1024:
                raise ValueError("invalid content length")
        except ValueError:
            self.send_error(400, "Invalid request body")
            return
        body = self.rfile.read(length) if length > 0 else None
        headers = {}
        content_type = self.headers.get("Content-Type")
        if content_type:
            headers["Content-Type"] = content_type
        accept = self.headers.get("Accept")
        if accept:
            headers["Accept"] = accept

        # Preserve the browser's authority and security context. Never trust
        # client-supplied X-Forwarded-* headers at the backend.
        for name in ("Host", "Origin", "Sec-Fetch-Site", "Sec-Fetch-Mode"):
            value = self.headers.get(name)
            if value:
                headers[name] = value

        req = urllib.request.Request(target, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                payload = resp.read()
                self.send_response(resp.status)
                resp_ct = resp.headers.get("Content-Type", "application/json")
                self.send_header("Content-Type", resp_ct)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
        except urllib.error.HTTPError as err:
            payload = err.read() if err.fp else b""
            self.send_response(err.code)
            err_ct = err.headers.get("Content-Type", "application/json") if err.headers else "application/json"
            self.send_header("Content-Type", err_ct)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            if payload:
                self.wfile.write(payload)
        except Exception as exc:
            msg = ('{"error":"Backend server unreachable: ' + str(exc).replace('"', "'") + '"}').encode("utf-8")
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(msg)))
            self.end_headers()
            self.wfile.write(msg)

    def do_GET(self):
        if self._is_proxied_path():
            self._proxy_to_backend("GET")
            return
        super().do_GET()

    def do_POST(self):
        if self._is_proxied_path():
            self._proxy_to_backend("POST")
            return
        self.send_error(405, "Method Not Allowed")

    def do_PUT(self):
        if self._is_proxied_path():
            self._proxy_to_backend("PUT")
            return
        self.send_error(405, "Method Not Allowed")

    def do_DELETE(self):
        if self._is_proxied_path():
            self._proxy_to_backend("DELETE")
            return
        self.send_error(405, "Method Not Allowed")

    def do_OPTIONS(self):
        if self._is_proxied_path():
            self._proxy_to_backend("OPTIONS")
            return
        self.send_error(405, "Method Not Allowed")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("PORT") or os.environ.get("PASEO_PORT") or 8000)
    bind = os.environ.get("HOST", "127.0.0.1")
    http.server.test(HandlerClass=MyHTTPRequestHandler, ServerClass=http.server.ThreadingHTTPServer, port=port, bind=bind)
