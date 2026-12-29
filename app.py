from flask import Flask, jsonify, request

from detector import (
    BRANDS,
    RISKY_TLDS,
    SHORTENERS,
    SUSPICIOUS_EXTENSIONS,
    analyze,
    analyze_message,
    defang,
    refang,
)

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 50_000


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.get("/api/health")
def health():
    return jsonify(
        status="ok",
        engine="PhishGuard v2.0",
        offline_only=True,
        stats={
            "brands": len(BRANDS),
            "shorteners": len(SHORTENERS),
            "risky_tlds": len(RISKY_TLDS),
            "risky_extensions": len(SUSPICIOUS_EXTENSIONS),
        },
    )


@app.post("/api/scan")
def scan():
    data = request.get_json(silent=True)
    url = data.get("url") if isinstance(data, dict) else None
    if not isinstance(url, str):
        return jsonify(error="Send a URL to check."), 400
    try:
        return jsonify(analyze(url))
    except ValueError as e:
        return jsonify(error=str(e)), 400


@app.post("/api/batch")
def batch_scan():
    data = request.get_json(silent=True)
    urls = data.get("urls") if isinstance(data, dict) else None
    if not isinstance(urls, list) or not urls:
        return jsonify(error="Send a non-empty list of URLs to scan."), 400
    if len(urls) > 25:
        return jsonify(error="Limit is 25 URLs per batch scan."), 400

    results = []
    counts = {"High": 0, "Medium": 0, "Low": 0, "Error": 0}
    for raw in urls:
        if not isinstance(raw, str) or not raw.strip():
            continue
        try:
            res = analyze(raw)
            counts[res["level"]] += 1
            results.append({"input": raw.strip(), "ok": True, "result": res})
        except ValueError as e:
            counts["Error"] += 1
            results.append({"input": raw.strip(), "ok": False, "error": str(e)})

    if not results:
        return jsonify(error="No valid lines found to scan."), 400

    valid_scores = [r["result"]["score"] for r in results if r["ok"]]
    avg_score = round(sum(valid_scores) / len(valid_scores), 1) if valid_scores else 0
    return jsonify(
        results=results,
        summary={
            "total": len(results),
            "high": counts["High"],
            "medium": counts["Medium"],
            "low": counts["Low"],
            "errors": counts["Error"],
            "avg_score": avg_score,
        },
    )


@app.post("/api/compare")
def compare_urls():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="Send two URLs (url_a and url_b) to compare."), 400
    url_a = data.get("url_a")
    url_b = data.get("url_b")
    if not isinstance(url_a, str) or not isinstance(url_b, str):
        return jsonify(error="Both URLs are required."), 400
    try:
        res_a = analyze(url_a)
        res_b = analyze(url_b)
    except ValueError as e:
        return jsonify(error=str(e)), 400
    diff = abs(res_a["score"] - res_b["score"])
    safer = "A" if res_a["score"] < res_b["score"] else "B" if res_b["score"] < res_a["score"] else "tie"
    return jsonify(a=res_a, b=res_b, score_diff=diff, safer=safer)


@app.post("/api/scan-message")
def scan_message():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="Send a message to analyze."), 400
    text = data.get("text")
    sender = data.get("sender", "")
    if not isinstance(text, str):
        return jsonify(error="Message text is required."), 400
    if not isinstance(sender, str):
        sender = ""
    try:
        return jsonify(analyze_message(text, sender=sender))
    except ValueError as e:
        return jsonify(error=str(e)), 400


@app.post("/api/defang")
def defang_url():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("text"), str):
        return jsonify(error="Provide text to defang or refang."), 400
    text = data["text"].strip()
    mode = data.get("mode", "defang")
    if len(text) > 2000:
        return jsonify(error="Input too long."), 400
    out = refang(text) if mode == "refang" else defang(text)
    return jsonify(input=text, output=out, mode=mode)


if __name__ == "__main__":
    app.run(debug=False)
