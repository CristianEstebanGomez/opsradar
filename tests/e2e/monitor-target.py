from time import sleep
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Handler(BaseHTTPRequestHandler):
    status = 200
    delay = 0

    def do_GET(self):
        sleep(self.delay)
        self.send_response(self.status)
        self.end_headers()

    def do_POST(self):
        match self.path:
            case "/fail":
                type(self).status = 503
                type(self).delay = 0
            case "/slow":
                type(self).status = 200
                type(self).delay = 2.2
            case "/recover":
                type(self).status = 200
                type(self).delay = 0
            case _:
                self.send_error(404)
                return
        self.send_response(204)
        self.end_headers()


ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
