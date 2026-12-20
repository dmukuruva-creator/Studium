"""Shared test helper (C24-T3): obtain the per-launch token cookie the way the browser does.

The server sets `studium_token` on the app page response; every API route needs it.
Tests fetch the page first and send the cookie back, exactly like a same-origin fetch.
The server must be serving from the project root (the tests chdir there).
"""
import http.client


def page_cookie(port, page="/studium.html"):
    """Return the `studium_token=<value>` pair from a page fetch, or None if absent."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    conn.request("GET", page, headers={"Host": "127.0.0.1:%d" % port})
    res = conn.getresponse()
    res.read()
    conn.close()
    header = res.getheader("Set-Cookie") or ""
    pair = header.split(";", 1)[0].strip()
    return pair if pair.startswith("studium_token=") else None
