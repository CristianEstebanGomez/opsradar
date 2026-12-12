from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    status = 200

    def do_GET(self):
        self.send_response(self.status)
        self.end_headers()

    def do_POST(self):
        match self.path:
            case "/fail":
                type(self).status = 503
            case "/recover":
                type(self).status = 200
            case _:
                self.send_error(404)
                return
        self.send_response(204)
        self.end_headers()


HTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
