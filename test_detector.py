import unittest

from app import app
from detector import analyze, analyze_message, defang, refang


class DetectorTests(unittest.TestCase):
    def test_levels(self):
        for url, level in [
            ("https://www.google.com", "Low"),
            ("https://www.paypal.com/signin", "Low"),
            ("http://paypa1-secure-login.xyz/signin", "High"),
            ("http://192.168.1.5/login", "High"),
            ("https://bit.ly/abc", "Medium"),
        ]:
            self.assertEqual(analyze(url)["level"], level, url)

    def test_bad_input(self):
        for url in ["", "hello", "two words.com", "ftp://x.com", "http://[bad"]:
            with self.assertRaises(ValueError, msg=url):
                analyze(url)

    def test_advanced_heuristics(self):
        # Homograph Cyrillic 'а'
        homo = analyze("https://\u0430pple-id-verify.top/login")
        self.assertEqual(homo["level"], "High")
        self.assertTrue(homo["confusables"])

        # Typosquatting via edit distance
        typo = analyze("https://microsft-account-check.xyz/auth")
        self.assertEqual(typo["level"], "High")
        self.assertIsNotNone(typo["brand_match"])

        # Obfuscated hex IPv4 + risky extension
        obf = analyze("http://0xc0a80105/banking/login.apk")
        self.assertEqual(obf["level"], "High")
        self.assertTrue(obf["anatomy"]["is_ip"])

        # Open redirect detection
        redir = analyze("https://example.org/?redirect=https://evil-portal.xyz")
        ids = {i["id"] for i in redir["indicators"]}
        self.assertIn("open_redirect", ids)

        # Dangerous javascript: scheme rejected safely with clear warning
        with self.assertRaises(ValueError):
            analyze("javascript:alert(1)")

    def test_defang_refang(self):
        raw = "https://paypa1-secure.xyz/login"
        safe = defang(raw)
        self.assertIn("hxxps[:]//", safe)
        self.assertIn("[.]", safe)
        self.assertEqual(refang(safe), raw)
        # Defanged input should also scan cleanly
        self.assertEqual(analyze(safe)["level"], "High")

    def test_message_analyzer(self):
        scam = analyze_message(
            "URGENT: Dear customer, your SBI account will be BLOCKED within 2 hours! "
            "Share OTP at http://sbi-kyc-update.xyz/verify",
            sender='"SBI Security" <alerts@gmail.com>',
        )
        self.assertEqual(scam["level"], "High")
        self.assertGreaterEqual(len(scam["tactics"]), 2)
        self.assertEqual(scam["url_count"], 1)
        self.assertTrue(scam["sender_findings"])

        legit = analyze_message(
            "Hi Riya, your receipt is ready inside https://github.com/settings/billing.",
            sender='"GitHub" <noreply@github.com>',
        )
        self.assertEqual(legit["level"], "Low")

    def test_api(self):
        client = app.test_client()
        self.assertEqual(client.get("/api/health").status_code, 200)
        self.assertEqual(client.post("/api/scan", json={"url": "example.com"}).status_code, 200)
        self.assertEqual(client.post("/api/scan", json=[1]).status_code, 400)

        # Batch
        batch = client.post("/api/batch", json={"urls": ["https://google.com", "http://paypa1.xyz/login"]})
        self.assertEqual(batch.status_code, 200)
        self.assertEqual(batch.get_json()["summary"]["total"], 2)

        # Compare
        cmp_res = client.post("/api/compare", json={
            "url_a": "https://www.paypal.com/signin",
            "url_b": "http://paypa1-secure-login.xyz/signin",
        })
        self.assertEqual(cmp_res.status_code, 200)
        self.assertEqual(cmp_res.get_json()["safer"], "A")

        # Scan message
        msg = client.post("/api/scan-message", json={"text": "Claim your free iPhone prize now! bit.ly/win"})
        self.assertEqual(msg.status_code, 200)

        # Defang
        df = client.post("/api/defang", json={"text": "https://bad.xyz", "mode": "defang"})
        self.assertEqual(df.status_code, 200)
        self.assertEqual(df.get_json()["output"], "hxxps[:]//bad[.]xyz")


if __name__ == "__main__":
    unittest.main()
