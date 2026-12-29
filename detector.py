"""Rule-based phishing URL & message analysis engine.

All analysis is purely local text inspection — URLs are never visited,
resolved, or fetched over the network.
"""
from collections import Counter
import ipaddress
import math
import re
import unicodedata
from urllib.parse import parse_qs, unquote, urlsplit

# Curated official brand -> legitimate registered domain(s)
BRANDS = {
    "google": ["google.com", "google.co.in", "youtube.com", "gmail.com"],
    "paypal": ["paypal.com"],
    "amazon": ["amazon.com", "amazon.in", "amazon.co.uk", "aws.amazon.com"],
    "microsoft": ["microsoft.com", "live.com", "outlook.com", "office.com", "microsoftonline.com"],
    "apple": ["apple.com", "icloud.com"],
    "facebook": ["facebook.com", "fb.com", "meta.com"],
    "instagram": ["instagram.com"],
    "whatsapp": ["whatsapp.com"],
    "netflix": ["netflix.com"],
    "linkedin": ["linkedin.com"],
    "github": ["github.com"],
    "dropbox": ["dropbox.com"],
    "adobe": ["adobe.com"],
    "discord": ["discord.com", "discordapp.com"],
    "steam": ["steampowered.com", "steamcommunity.com"],
    "telegram": ["telegram.org", "t.me"],
    "twitter": ["twitter.com", "x.com"],
    "coinbase": ["coinbase.com"],
    "binance": ["binance.com"],
    "stripe": ["stripe.com"],
    "chase": ["chase.com"],
    "wellsfargo": ["wellsfargo.com"],
    "bankofamerica": ["bankofamerica.com"],
    "citibank": ["citi.com", "citibank.com"],
    "sbi": ["sbi.co.in", "onlinesbi.sbi", "onlinesbi.com"],
    "hdfc": ["hdfcbank.com", "hdfcbank.net"],
    "icici": ["icicibank.com"],
    "axis": ["axisbank.com"],
    "kotak": ["kotak.com", "kotakbank.com"],
    "paytm": ["paytm.com"],
    "phonepe": ["phonepe.com"],
    "razorpay": ["razorpay.com"],
    "npci": ["npci.org.in"],
    "irctc": ["irctc.co.in"],
    "fedex": ["fedex.com"],
    "dhl": ["dhl.com"],
    "usps": ["usps.com"],
    "ups": ["ups.com"],
    "indiapost": ["indiapost.gov.in"],
    "incometax": ["incometax.gov.in"],
}

SHORTENERS = {
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "ow.ly", "cutt.ly",
    "rb.gy", "shorturl.at", "tiny.cc", "buff.ly", "rebrand.ly", "s.id",
    "v.gd", "t.ly", "bit.do", "bl.ink", "short.io", "lnkd.in", "db.tt",
    "qr.ae", "adf.ly", "bc.vc", "j.mp", "trib.al",
}

RISKY_TLDS = {
    "tk", "ml", "ga", "cf", "gq", "xyz", "top", "zip", "mov", "click",
    "loan", "work", "buzz", "rest", "quest", "support", "icu", "vip",
    "sbs", "cfd", "hair", "surf", "cam", "monster", "country", "kim",
    "men", "stream", "download", "review", "faith", "racing", "win",
    "bid", "party", "trade", "date", "science", "link", "pw", "cc",
}

SUSPICIOUS_EXTENSIONS = {
    ".exe", ".apk", ".scr", ".bat", ".cmd", ".ps1", ".vbs", ".js", ".jse",
    ".msi", ".iso", ".img", ".dmg", ".hta", ".docm", ".xlsm", ".pptm",
    ".jar", ".pif", ".lnk", ".zip", ".rar", ".7z",
}

REDIRECT_PARAMS = {
    "redirect", "redirect_uri", "redirect_url", "next", "url", "goto",
    "return", "return_to", "return_url", "dest", "destination", "target",
    "continue", "forward", "ref", "out", "link", "callback",
}

MULTIPART_SUFFIXES = {
    "co.in", "net.in", "org.in", "gov.in", "ac.in", "nic.in", "edu.in",
    "co.uk", "org.uk", "gov.uk", "ac.uk", "me.uk",
    "com.au", "net.au", "org.au", "gov.au",
    "co.jp", "co.nz", "com.br", "com.sg", "com.mx", "co.za",
}

FREE_EMAIL_DOMAINS = {
    "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com",
    "aol.com", "icloud.com", "proton.me", "protonmail.com", "yandex.com",
    "mail.com", "gmx.com", "rediffmail.com", "zoho.com",
}

KEYWORD_GROUPS = {
    "login": "auth", "signin": "auth", "sign-in": "auth", "logon": "auth",
    "password": "auth", "passcode": "auth", "credential": "auth", "otp": "auth",
    "mfa": "auth", "2fa": "auth", "authenticate": "auth", "verify": "auth",
    "verification": "auth", "unlock": "auth", "restore": "auth",
    "secure": "trust", "security": "trust", "confirm": "trust", "update": "trust",
    "validate": "trust", "alert": "urgency", "suspended": "urgency",
    "locked": "urgency", "urgent": "urgency", "expired": "urgency",
    "immediately": "urgency", "warning": "urgency", "claim": "lure",
    "account": "financial", "banking": "financial", "wallet": "financial",
    "billing": "financial", "invoice": "financial", "payment": "financial",
    "refund": "financial", "kyc": "financial", "upi": "financial",
    "free": "lure", "reward": "lure", "bonus": "lure", "prize": "lure",
    "gift": "lure", "winner": "lure", "lottery": "lure", "cashback": "lure",
}

# Keep legacy short list for exact phrasing compatibility
LEGACY_KEYWORDS = [
    "login", "verify", "secure", "update", "account",
    "banking", "confirm", "password", "free", "reward",
]

# Common Unicode homoglyph / confusable characters (Cyrillic, Greek, etc.)
CONFUSABLES = {
    "\u0430": ("a", "Cyrillic"), "\u0435": ("e", "Cyrillic"), "\u043e": ("o", "Cyrillic"),
    "\u0440": ("p", "Cyrillic"), "\u0441": ("c", "Cyrillic"), "\u0443": ("y", "Cyrillic"),
    "\u0445": ("x", "Cyrillic"), "\u0456": ("i", "Cyrillic"), "\u0455": ("s", "Cyrillic"),
    "\u0458": ("j", "Cyrillic"), "\u04bb": ("h", "Cyrillic"), "\u0501": ("d", "Cyrillic"),
    "\u043c": ("m", "Cyrillic"), "\u043d": ("h", "Cyrillic"), "\u043a": ("k", "Cyrillic"),
    "\u0432": ("b", "Cyrillic"), "\u0442": ("t", "Cyrillic"),
    "\u03b1": ("a", "Greek"), "\u03bf": ("o", "Greek"), "\u03c1": ("p", "Greek"),
    "\u03bd": ("v", "Greek"), "\u03b5": ("e", "Greek"), "\u03ba": ("k", "Greek"),
    "\u03b9": ("i", "Greek"), "\u03c5": ("u", "Greek"), "\u03c7": ("x", "Greek"),
    "\u03b7": ("n", "Greek"),
    "\u0131": ("i", "Latin dotless"), "\u0261": ("g", "Latin small"),
    "\u2010": ("-", "Unicode hyphen"), "\u2011": ("-", "Non-breaking hyphen"),
    "\u2013": ("-", "En dash"), "\u2212": ("-", "Minus sign"),
}

# Social engineering patterns for email/SMS message analyzer
MESSAGE_TACTICS = {
    "Urgency & Threats": {
        "points": 22,
        "severity": "high",
        "advice": "Attackers rush you so you don't pause to verify. Real organizations rarely force action in minutes.",
        "patterns": [
            r"\bwithin\s+\d+\s*(hour|hours|hr|hrs|minute|minutes|min|mins|day|days)\b",
            r"\bimmediately\b", r"\bact\s+now\b", r"\bfinal\s+(notice|warning)\b",
            r"\bsuspend(ed)?\b", r"\bdeactivat(e|ed|ion)\b", r"\bterminated\b",
            r"\block(ed)?\s+out\b", r"\baccount\s+(closed|will\s+close|restricted|frozen|blocked)\b",
            r"\blegal\s+action\b", r"\barrest\b", r"\bwarrant\b", r"\bpenalty\b",
            r"\bunauthorized\s+(access|activity|login|transaction)\b", r"\burgent\b",
            r"\bexpire(s|d)?\s+(today|soon|tonight)\b",
        ],
    },
    "Credential & Secret Trap": {
        "points": 28,
        "severity": "critical",
        "advice": "Never share passwords, OTPs, PINs, CVVs, or recovery phrases via links, email, chat, or phone.",
        "patterns": [
            r"\botp\b", r"\bone[- ]time\s+password\b", r"\bpin\b", r"\bcvv\b",
            r"\bpassword\b", r"\bpasscode\b", r"\bseed\s+phrase\b",
            r"\brecovery\s+phrase\b", r"\bsecret\s+key\b", r"\bssn\b",
            r"\bsocial\s+security\b", r"\baadhaar\b", r"\bpan\s+card\b",
            r"\bbank\s+(details|credentials|account\s+number)\b", r"\bcard\s+number\b",
            r"\bkyc\s+(update|verification|expire|pending)\b", r"\bverify\s+your\s+(identity|account|login)\b",
        ],
    },
    "Financial & Payment Lure": {
        "points": 20,
        "severity": "high",
        "advice": "Double-check payment requests, invoices, and refunds independently using an official app or known number.",
        "patterns": [
            r"\bwire\s+transfer\b", r"\bgift\s+cards?\b", r"\bcrypto(currency)?\b",
            r"\bbitcoin\b", r"\busdt\b", r"\brefund\b", r"\boverdue\b",
            r"\bprocessing\s+fee\b", r"\bcustoms\s+(fee|charge|duty)\b",
            r"\bunpaid\s+invoice\b", r"\btax\s+refund\b", r"\bupi\b",
            r"\bcollect\s+request\b", r"\btransfer\s+now\b", r"\bfailed\s+delivery\b",
        ],
    },
    "Prize & Reward Bait": {
        "points": 18,
        "severity": "medium",
        "advice": "If an unexpected prize, cashback, or giveaway sounds too good to be true, it almost always is.",
        "patterns": [
            r"\bcongratulations\b", r"\byou('ve|\s+have)\s+won\b", r"\bwinner\b",
            r"\blottery\b", r"\bjackpot\b", r"\bclaim\s+(your|now|free|prize|reward)\b",
            r"\bfree\s+(iphone|gift|voucher|money|crypto|laptop)\b",
            r"\bselected\s+(as\s+a|to\s+receive)\b", r"\bcashback\b", r"\bexclusive\s+bonus\b",
        ],
    },
    "Generic Greeting / Authority": {
        "points": 12,
        "severity": "medium",
        "advice": "Phishing blasts often use generic greetings like 'Dear Customer' and borrow authority from banks or IT.",
        "patterns": [
            r"\bdear\s+(customer|user|valued|member|client|sir/madam|account\s+holder)\b",
            r"\bkindly\s+(verify|click|update|confirm|respond|open)\b",
            r"\bit\s+(helpdesk|department|support\s+team)\b",
            r"\bsecurity\s+(team|department|alert)\b",
            r"\btax\s+department\b", r"\bincome\s+tax\b", r"\bpolice\b", r"\bcyber\s+cell\b",
        ],
    },
    "Risky Attachment / Action": {
        "points": 18,
        "severity": "high",
        "advice": "Avoid opening unexpected attachments, installing APKs from links, or enabling document macros.",
        "patterns": [
            r"\bopen\s+(the\s+)?attachment\b", r"\battached\s+(file|invoice|pdf|document|receipt)\b",
            r"\benable\s+macros?\b", r"\benable\s+content\b", r"\binstall\s+(the\s+)?apk\b",
            r"\bdownload\s+and\s+(install|run|open)\b", r"\breply\s+with\s+your\b",
            r"\bdo\s+not\s+(tell|share\s+this|ignore)\b",
        ],
    },
}

# Precompiled regex for extracting URLs (including defanged forms) from text
URL_EXTRACT_RE = re.compile(
    r"(?:(?:hxxps?|https?)(?:\[:\]|:)//[^\s<>\"')\]}]+|"
    r"\b(?:www\.)?[a-zA-Z0-9-]+(?:\[\.\]|\.)[a-zA-Z0-9.-]+(?:/[^\s<>\"')\]}]*)?)",
    re.IGNORECASE,
)


def shannon_entropy(text):
    """Return Shannon entropy in bits per character."""
    if not text:
        return 0.0
    counts = Counter(text)
    total = len(text)
    return round(-sum((c / total) * math.log2(c / total) for c in counts.values()), 2)


def levenshtein(a, b):
    """Compute Levenshtein edit distance between two short strings."""
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr.append(min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def defang(url):
    """Convert a clickable URL into a safe, non-clickable representation."""
    text = url.strip()
    text = re.sub(r"^https://", "hxxps[:]//", text, flags=re.IGNORECASE)
    text = re.sub(r"^http://", "hxxp[:]//", text, flags=re.IGNORECASE)
    if "[:]//" in text:
        scheme, rest = text.split("[:]//", 1)
        if "/" in rest:
            host_part, path_part = rest.split("/", 1)
            return f"{scheme}[:]//{host_part.replace('.', '[.]')}/{path_part}"
        return f"{scheme}[:]//{rest.replace('.', '[.]')}"
    return text.replace(".", "[.]")


def refang(text):
    """Restore a defanged URL back to standard URL notation (never fetched)."""
    out = text.strip()
    out = re.sub(r"^hxxps\[:\]//", "https://", out, flags=re.IGNORECASE)
    out = re.sub(r"^hxxp\[:\]//", "http://", out, flags=re.IGNORECASE)
    out = re.sub(r"^hxxps://", "https://", out, flags=re.IGNORECASE)
    out = re.sub(r"^hxxp://", "http://", out, flags=re.IGNORECASE)
    out = out.replace("[.]", ".").replace("(.)", ".").replace("[:]", ":")
    return out


def _normalize_leet(text):
    """Map common visual substitutions (digits & digraphs) to ASCII letters."""
    s = text.lower()
    for ch, (ascii_eq, _) in CONFUSABLES.items():
        s = s.replace(ch, ascii_eq)
    s = s.replace("rn", "m").replace("vv", "w").replace("cl", "d")
    s = s.replace("0", "o").replace("1", "l").replace("3", "e").replace("4", "a")
    s = s.replace("5", "s").replace("8", "b").replace("@", "a").replace("$", "s")
    return s


def _extract_confusables(host):
    """Return details about non-ASCII confusable or punycode characters in host."""
    items = []
    seen = set()
    for ch in host:
        if ord(ch) > 127 and ch not in seen:
            seen.add(ch)
            info = CONFUSABLES.get(ch)
            try:
                uname = unicodedata.name(ch)
            except ValueError:
                uname = "UNKNOWN CHARACTER"
            items.append({
                "char": ch,
                "codepoint": f"U+{ord(ch):04X}",
                "name": uname,
                "looks_like": info[0] if info else "?",
                "script": info[1] if info else "Non-ASCII",
            })
    return items


def _parse_obfuscated_ip(host):
    """Detect decimal, hex, or octal IPv4 obfuscation (e.g., 0xc0a80101, 3232235777)."""
    if not host:
        return None
    # Standard IPv4 / IPv6
    try:
        ipaddress.ip_address(host)
        return ("standard", str(ipaddress.ip_address(host)))
    except ValueError:
        pass
    # Pure decimal integer IPv4 (e.g., 3232235777)
    if re.fullmatch(r"\d{7,10}", host):
        val = int(host)
        if 0 <= val <= 0xFFFFFFFF:
            return ("decimal", str(ipaddress.IPv4Address(val)))
    # Hex single integer IPv4 (e.g., 0xc0a80101)
    if re.fullmatch(r"0x[0-9a-fA-F]{1,8}", host):
        val = int(host, 16)
        return ("hex", str(ipaddress.IPv4Address(val)))
    # Dotted hex/octal (e.g., 0xc0.0xa8.0x01.0x01 or 0300.0250.0001.0001)
    parts = host.split(".")
    if len(parts) == 4 and all(re.fullmatch(r"(0x[0-9a-fA-F]+|0[0-7]+|\d+)", p) for p in parts):
        if any(p.startswith("0x") or (len(p) > 1 and p.startswith("0")) for p in parts):
            try:
                octets = [int(p, 0) for p in parts]
                if all(0 <= o <= 255 for o in octets):
                    return ("mixed-base", ".".join(str(o) for o in octets))
            except ValueError:
                pass
    return None


def _split_domain(host):
    """Split a hostname into (subdomains, registered_domain, tld)."""
    labels = [l for l in host.split(".") if l]
    if len(labels) < 2:
        return ([], host, "")
    last_two = ".".join(labels[-2:])
    if last_two in MULTIPART_SUFFIXES and len(labels) >= 3:
        return (labels[:-3], ".".join(labels[-3:]), last_two)
    return (labels[:-2], last_two, labels[-1])


def _grade(score):
    if score <= 5:
        return "A+"
    if score <= 15:
        return "A"
    if score <= 24:
        return "B"
    if score <= 40:
        return "C"
    if score <= 54:
        return "D"
    if score <= 74:
        return "E"
    return "F"


def _badge(score):
    if score >= 75:
        return "Critical"
    if score >= 55:
        return "Dangerous"
    if score >= 25:
        return "Suspicious"
    if score >= 10:
        return "Minor Caution"
    return "Low Risk"


def analyze(raw):
    """Analyze a single URL string purely as text and return rich risk telemetry."""
    if not isinstance(raw, str):
        raise ValueError("Enter one web address without spaces.")
    cleaned = refang(raw).strip().replace("\\", "/")  # browsers treat \ like /
    if not cleaned or len(cleaned) > 2000 or any(c.isspace() for c in cleaned):
        raise ValueError("Enter one web address without spaces.")

    lowered_raw = cleaned.lower()
    if lowered_raw.startswith(("javascript:", "data:", "vbscript:", "file:")):
        scheme_name = lowered_raw.split(":", 1)[0]
        raise ValueError(
            f"Dangerous '{scheme_name}:' scheme detected. Only http/https links are analyzed — never open '{scheme_name}:' links from untrusted sources."
        )

    url = cleaned if "://" in cleaned else "https://" + cleaned
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").rstrip(".").lower()
        port = parts.port
    except ValueError:
        raise ValueError("That address is not formatted correctly.")

    obf_ip = _parse_obfuscated_ip(host)
    if parts.scheme not in ("http", "https") or ("." not in host and ":" not in host and not obf_ip):
        raise ValueError("Enter a web address such as https://example.com")

    found = []
    positives = []
    cat_points = Counter()

    def flag(rule_id, category, severity, points, reason, detail="", advice=""):
        found.append({
            "id": rule_id,
            "category": category,
            "severity": severity,
            "points": points,
            "reason": reason,
            "detail": detail,
            "advice": advice,
        })
        cat_points[category] += points

    def positive(reason, detail=""):
        positives.append({"reason": reason, "detail": detail})

    # 1. IP Address (standard or obfuscated)
    is_ip = obf_ip is not None
    if is_ip:
        ip_kind, decoded_ip = obf_ip
        if ip_kind == "standard":
            flag(
                "raw_ip", "Domain", "high", 40,
                "Uses a raw IP address instead of a domain name.",
                f"Detected IP: {decoded_ip}",
                "Legitimate consumer services almost always use a registered domain name, not a raw IP.",
            )
        else:
            flag(
                "obfuscated_ip", "Obfuscation", "critical", 50,
                f"Uses an obfuscated ({ip_kind}) IP address to hide the destination.",
                f"Decodes to IP: {decoded_ip}",
                "Attackers encode IP addresses in hex, octal, or decimal to sneak past casual inspection.",
            )

    labels = host.split(".")
    subdomains, registered_domain, tld = _split_domain(host) if not is_ip else ([], host, "")

    # 2. Userinfo / @ symbol trick
    if "@" in parts.netloc:
        fake_prefix = parts.netloc.split("@", 1)[0]
        flag(
            "at_symbol", "Obfuscation", "high", 35,
            "Has an @ symbol, which can hide the real destination.",
            f"Browsers ignore '{fake_prefix}@' and actually connect to '{host}'.",
            "Always read the text immediately AFTER the '@' symbol and BEFORE the first '/'.",
        )

    # 3. Transport / HTTPS
    if parts.scheme == "http":
        flag(
            "no_https", "Transport", "medium", 15,
            "Does not use HTTPS, so data is not encrypted.",
            "Plain HTTP traffic can be read or modified on public Wi-Fi and networks.",
            "Never enter passwords, OTPs, or card details on an http:// page.",
        )
    else:
        positive("Uses HTTPS encryption.", "Note: HTTPS encrypts traffic, though phishing sites can also use HTTPS.")

    # 4. Unusual port
    if port not in (None, 80, 443):
        flag(
            "unusual_port", "Transport", "medium", 15,
            "Uses an unusual port number.",
            f"Port :{port} is uncommon for standard public websites (usually 80 or 443).",
            "Unexpected port numbers often indicate temporary or compromised servers.",
        )

    # 5. International / Punycode / Homograph confusables
    confusables = _extract_confusables(host)
    has_punycode = any(x.startswith("xn--") for x in labels)
    if has_punycode or not host.isascii():
        detail_bits = []
        if has_punycode:
            detail_bits.append("Contains punycode ('xn--') encoded labels.")
        if confusables:
            desc = ", ".join(f"'{c['char']}' ({c['script']}, looks like '{c['looks_like']}')" for c in confusables[:4])
            detail_bits.append(f"Suspicious lookalike chars: {desc}")
        flag(
            "homograph", "Obfuscation", "high", 30,
            "Uses international characters that can imitate other letters.",
            " ".join(detail_bits) or "Non-ASCII domain characters detected.",
            "Homograph attacks swap Latin letters with identical-looking Cyrillic or Greek glyphs.",
        )
    else:
        positive("Uses clean ASCII characters.", "No punycode or foreign-script lookalike letters in the domain.")

    # 6. URL Shortener
    is_shortener = host in SHORTENERS or registered_domain in SHORTENERS
    if is_shortener:
        flag(
            "shortener", "Destination", "medium", 30,
            "Is a shortened link, so the destination is hidden.",
            f"'{registered_domain or host}' redirects to another URL you cannot see yet.",
            "Do not click unexpected short links; ask the sender for the full address.",
        )

    # 7. Domain structure & brand checks
    brand_hit = None
    official_match = None
    if not is_ip:
        # Check if legitimately an official domain
        for brand, official_list in BRANDS.items():
            if any(host == d or host.endswith("." + d) for d in official_list):
                official_match = (brand, official_list[0])
                positive(
                    f"Matches listed official domain for {brand.title()}.",
                    f"Registered domain '{registered_domain}' is in PhishGuard's curated reference list.",
                )
                break

        if len(labels) > 4:
            flag(
                "many_subdomains", "Domain", "medium", 15,
                "Has many subdomains.",
                f"Detected {len(subdomains)} subdomain level(s) before '{registered_domain}'.",
                "Attackers stack familiar words as subdomains while placing their real domain at the end.",
            )
        if host.count("-") >= 2:
            flag(
                "many_hyphens", "Domain", "low", 10,
                "Domain contains several hyphens.",
                f"Found {host.count('-')} hyphens in '{host}'.",
                "Phishing domains frequently join brand names with words using dashes (e.g. brand-secure-login).",
            )
        if tld in RISKY_TLDS:
            flag(
                "risky_tld", "Domain", "medium", 20,
                f"Ends in .{tld}, which this tool treats as higher risk.",
                f"The .{tld} extension is heavily abused in disposable phishing campaigns.",
                "Pay extra attention to the registered domain when the extension is uncommon or very cheap.",
            )

        # Entropy check on the primary domain label (exclude standard suffixes/www)
        main_label = registered_domain.split(".")[0] if registered_domain else ""
        domain_entropy = shannon_entropy(main_label)
        if len(main_label) >= 10 and domain_entropy >= 3.55 and not official_match:
            flag(
                "high_entropy", "Domain", "medium", 15,
                "Domain name looks randomized or auto-generated.",
                f"'{main_label}' has high character randomness (entropy {domain_entropy} bits/char).",
                "Random strings are often generated automatically to dodge blocklists.",
            )

        # Brand impersonation: exact / leet / homograph / subdomain spoofing / typosquatting
        lookalike_host = _normalize_leet(host)
        lookalike_tokens = lookalike_host.replace("-", ".").split(".")
        domain_name_only = _normalize_leet(main_label)
        domain_tokens = domain_name_only.split("-")

        for brand, official_list in BRANDS.items():
            genuine = any(host == d or host.endswith("." + d) for d in official_list)
            if genuine:
                continue
            # Check exact or leet match
            hit = brand in lookalike_tokens if len(brand) < 5 else brand in lookalike_host
            match_type = "combo-squatting / impersonation"
            if hit:
                if any(brand in s for s in subdomains):
                    match_type = "subdomain spoofing"
                elif _normalize_leet(host) != host:
                    match_type = "lookalike / leet-speak spoofing"
                brand_hit = {
                    "brand": brand,
                    "official": official_list[0],
                    "type": match_type,
                }
                flag(
                    "brand_impersonation", "Identity", "critical", 45,
                    f"Mentions '{brand}' but is not on its listed official domain.",
                    f"Pattern: {match_type}. Real domain checked is '{registered_domain}', not '{official_list[0]}'.",
                    f"Close this link and manually visit {official_list[0]} or use its official app.",
                )
                break

        # Typosquatting via Levenshtein distance if no direct brand hit
        if not brand_hit and not official_match:
            candidates = [main_label, domain_name_only] + domain_tokens
            for brand, official_list in BRANDS.items():
                if len(brand) < 5:
                    continue
                for cand in candidates:
                    if not cand or cand == brand:
                        continue
                    dist = levenshtein(cand, brand)
                    max_dist = 1 if len(brand) <= 6 else 2
                    if 1 <= dist <= max_dist and abs(len(cand) - len(brand)) <= 1:
                        brand_hit = {
                            "brand": brand,
                            "official": official_list[0],
                            "type": f"typosquatting ({dist} edit{'s' if dist > 1 else ''} from '{brand}')",
                        }
                        flag(
                            "typosquatting", "Identity", "high", 38,
                            f"Domain looks very similar to '{brand}' (possible typo trick).",
                            f"'{cand}' is only {dist} character change(s) away from '{brand}' ({official_list[0]}).",
                            f"Watch for swapped, missing, or doubled letters. Official domain: {official_list[0]}.",
                        )
                        break
                if brand_hit:
                    break

    # 8. Keywords (keep legacy wording/scoring behavior consistent)
    full_text = (host + parts.path + "?" + parts.query).lower()
    legacy_words = [w for w in LEGACY_KEYWORDS if w in full_text]
    extra_words = [
        w for w in KEYWORD_GROUPS
        if w not in legacy_words and re.search(rf"(?<![a-z]){re.escape(w)}(?![a-z])", full_text)
    ]
    matched_words = legacy_words + extra_words
    if matched_words:
        pts = min(10 * len(legacy_words) + 6 * len(extra_words), 25)
        groups = sorted({KEYWORD_GROUPS.get(w, "general") for w in matched_words})
        flag(
            "keywords", "Content", "medium" if pts >= 15 else "low", pts,
            "Contains pressure or login words: " + ", ".join(matched_words[:8]) + ".",
            f"Detected keyword categories: {', '.join(groups)}.",
            "Suspicious URLs often pack words like 'verify', 'urgent', 'otp', or 'login' to push quick clicks.",
        )

    # 9. Suspicious file extension download
    path_lower = parts.path.lower()
    matched_ext = next((ext for ext in SUSPICIOUS_EXTENSIONS if path_lower.endswith(ext)), None)
    if matched_ext:
        flag(
            "risky_ext", "Content", "high", 25,
            f"Points directly to a potentially risky file ({matched_ext}).",
            "Executable scripts, APKs, archives, and macro-enabled docs are common malware delivery payloads.",
            "Never run or install files downloaded from an unsolicited link.",
        )

    # 10. Open redirect / nested URL parameter
    q_params = parse_qs(parts.query)
    nested_redirects = []
    for k, vals in q_params.items():
        if k.lower() in REDIRECT_PARAMS:
            for v in vals:
                dv = unquote(v).lower()
                if dv.startswith(("http://", "https://")) or "://" in dv:
                    nested_redirects.append(f"{k}={unquote(v)[:50]}")
    if nested_redirects:
        flag(
            "open_redirect", "Destination", "medium", 20,
            "Contains a redirect parameter pointing to another web address.",
            f"Parameter preview: {nested_redirects[0]}",
            "Attackers abuse open redirects on trusted sites to silently bounce victims to a fake page.",
        )

    # 11. Encoding & path tricks
    encoded_count = len(re.findall(r"%[0-9a-fA-F]{2}", url))
    double_encoded = bool(re.search(r"%25[0-9a-fA-F]{2}", url))
    if double_encoded or encoded_count >= 6:
        flag(
            "encoding_trick", "Obfuscation", "medium", 15,
            "Uses heavy percent-encoding that can disguise the real path or destination.",
            f"Found {encoded_count} encoded sequence(s){' including double-encoding' if double_encoded else ''}.",
            "Heavy encoding is often used to obscure malicious keywords or bypass simple filters.",
        )
    if "//" in parts.path:
        flag(
            "double_slash_path", "Obfuscation", "low", 10,
            "Contains extra double slashes ('//') inside the path.",
            "Sometimes used to visually mimic a second website address inside a URL.",
            "Only the host immediately after the first '://' controls where you go.",
        )

    # 12. Excessive length & digits
    if len(url) > 90:
        flag(
            "long_url", "Content", "low", 10,
            "The address is unusually long.",
            f"Length is {len(url)} characters (average clean URLs are far shorter).",
            "Long URLs push the real domain off-screen on mobile phones and emails.",
        )
    elif len(url) <= 45 and not is_shortener and not is_ip:
        positive("Short, easy-to-inspect URL.", f"Only {len(url)} characters long.")

    if not is_ip and registered_domain:
        digits = sum(c.isdigit() for c in registered_domain.split(".")[0])
        if digits >= 4:
            flag(
                "many_digits", "Domain", "low", 10,
                "Primary domain contains many digits.",
                f"Found {digits} digits in '{registered_domain.split('.')[0]}'.",
                "Phishing kits frequently spin up numbered clones like bank-login-4829.com.",
            )

    score = min(sum(f["points"] for f in found), 100)
    level = "High" if score >= 55 else "Medium" if score >= 25 else "Low"
    grade = _grade(score)
    badge = _badge(score)

    if level == "High":
        summary = "Multiple high-risk signals detected. Do not open this link or enter any personal details."
    elif level == "Medium":
        summary = "This link shows caution flags. Verify its source independently before clicking."
    else:
        summary = "Few or no phishing rules triggered. Still stay cautious if the message feels unexpected."

    # Normalize category scores (0-100 cap per category for visual chart)
    categories = {
        "Identity": min(cat_points["Identity"], 100),
        "Obfuscation": min(cat_points["Obfuscation"], 100),
        "Domain": min(cat_points["Domain"], 100),
        "Transport": min(cat_points["Transport"], 100),
        "Destination": min(cat_points["Destination"], 100),
        "Content": min(cat_points["Content"], 100),
    }

    return {
        "url": url,
        "defanged": defang(url),
        "host": host,
        "score": score,
        "level": level,
        "grade": grade,
        "badge": badge,
        "summary": summary,
        "indicators": found,
        "positive_signals": positives,
        "categories": categories,
        "confusables": confusables,
        "brand_match": brand_hit,
        "official_match": {"brand": official_match[0], "domain": official_match[1]} if official_match else None,
        "anatomy": {
            "scheme": parts.scheme,
            "userinfo": parts.netloc.split("@", 1)[0] if "@" in parts.netloc else "",
            "subdomains": subdomains,
            "registered_domain": registered_domain,
            "tld": tld,
            "port": port,
            "path": parts.path or "/",
            "query": parts.query,
            "query_params": {k: v[:2] for k, v in list(q_params.items())[:8]},
            "fragment": parts.fragment,
            "length": len(url),
            "entropy": shannon_entropy(registered_domain.split(".")[0] if registered_domain else host),
            "is_ip": is_ip,
            "is_shortener": is_shortener,
        },
    }


def _extract_urls(text):
    """Extract unique candidate URLs from an email or SMS message."""
    seen = set()
    urls = []
    for match in URL_EXTRACT_RE.finditer(text):
        cand = match.group(0).rstrip(".,;:!?)")
        # Ignore bare email addresses like user@domain.com
        start = match.start()
        if start > 0 and text[start - 1] == "@":
            continue
        if len(cand) < 4 or "." not in cand and "[.]" not in cand:
            continue
        norm = refang(cand)
        no_scheme = re.sub(r"^https?://", "", norm, flags=re.IGNORECASE)
        host_guess = no_scheme.split("/")[0].split("?")[0].split(":")[0]
        if "@" in host_guess:
            host_guess = host_guess.split("@")[-1]
        tld_guess = host_guess.split(".")[-1].lower()
        if len(tld_guess) < 2 or not (tld_guess.isalpha() or tld_guess.isdigit()):
            continue
        if norm.lower() not in seen:
            seen.add(norm.lower())
            urls.append(norm)
    return urls[:10]


def analyze_message(text, sender=""):
    """Analyze an email/SMS/chat message for social engineering tactics and risky links."""
    if not isinstance(text, str) or not text.strip():
        raise ValueError("Paste an email, SMS, or chat message to analyze.")
    if len(text) > 10000:
        raise ValueError("Message is too long (limit: 10,000 characters).")

    tactics = []
    highlighted_terms = []
    seen_terms = set()
    total_points = 0

    for tactic_name, cfg in MESSAGE_TACTICS.items():
        hits = []
        for pat in cfg["patterns"]:
            for m in re.finditer(pat, text, flags=re.IGNORECASE):
                phrase = m.group(0)
                key = phrase.lower()
                if key not in {h.lower() for h in hits}:
                    hits.append(phrase)
                if key not in seen_terms:
                    seen_terms.add(key)
                    highlighted_terms.append({
                        "term": phrase,
                        "tactic": tactic_name,
                        "severity": cfg["severity"],
                    })
        if hits:
            bonus = min((len(hits) - 1) * 4, 12)
            pts = cfg["points"] + bonus
            total_points += pts
            tactics.append({
                "name": tactic_name,
                "severity": cfg["severity"],
                "points": pts,
                "matches": hits[:6],
                "advice": cfg["advice"],
            })

    # Excessive caps / exclamation marks (emotional pressure cues)
    letters = [c for c in text if c.isalpha()]
    upper_ratio = (sum(1 for c in letters if c.isupper()) / len(letters)) if len(letters) >= 20 else 0
    if upper_ratio >= 0.45:
        total_points += 10
        tactics.append({
            "name": "Shouting / High-Pressure Tone",
            "severity": "low",
            "points": 10,
            "matches": [f"{int(upper_ratio * 100)}% UPPERCASE"],
            "advice": "Excessive ALL-CAPS is a classic pressure tactic used to create panic.",
        })
    if "!!!" in text or "???" in text:
        total_points += 6
        tactics.append({
            "name": "Alarmist Punctuation",
            "severity": "low",
            "points": 6,
            "matches": ["!!! / ???"],
            "advice": "Repeated exclamation or question marks often signal spam or scam urgency.",
        })

    # Sender analysis
    sender_findings = []
    sender_clean = (sender or "").strip()
    if sender_clean:
        email_match = re.search(r"([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})", sender_clean)
        display_part = sender_clean.split("<")[0].strip().lower() if "<" in sender_clean else ""
        if email_match:
            sender_domain = email_match.group(2).lower()
            _, sender_reg, _ = _split_domain(sender_domain)
            # Brand claimed in display name or body vs sender domain
            check_text = display_part + " " + text.lower()
            for brand, official_list in BRANDS.items():
                if re.search(rf"\b{re.escape(brand)}\b", check_text):
                    is_official = any(sender_domain == d or sender_domain.endswith("." + d) for d in official_list)
                    if not is_official:
                        if sender_reg in FREE_EMAIL_DOMAINS:
                            pts = 28
                            msg = f"Claims '{brand.title()}' but sent from free email provider '{sender_reg}'."
                            sev = "critical"
                        else:
                            pts = 24
                            msg = f"Mentions '{brand.title()}' but sender domain '{sender_reg}' is not its official domain ({official_list[0]})."
                            sev = "high"
                        total_points += pts
                        sender_findings.append({
                            "severity": sev,
                            "points": pts,
                            "reason": msg,
                            "advice": f"Official {brand.title()} emails come from {official_list[0]}.",
                        })
                        break
            if sender_reg.split(".")[-1] in RISKY_TLDS:
                total_points += 16
                sender_findings.append({
                    "severity": "medium",
                    "points": 16,
                    "reason": f"Sender uses a higher-risk email extension (.{sender_reg.split('.')[-1]}).",
                    "advice": "Verify the sender independently before replying.",
                })
        elif re.fullmatch(r"\+?[\d\s()-]{7,18}", sender_clean):
            sender_findings.append({
                "severity": "low",
                "points": 0,
                "reason": "Sent from a raw phone number rather than a verified sender ID.",
                "advice": "Banks and major services rarely send urgent link-based notices from personal numbers.",
            })

    # Scan extracted URLs
    extracted_raw = _extract_urls(text)
    extracted_urls = []
    worst_url_score = 0
    for u in extracted_raw:
        try:
            scan_res = analyze(u)
            extracted_urls.append(scan_res)
            worst_url_score = max(worst_url_score, scan_res["score"])
        except ValueError:
            continue

    if worst_url_score >= 55:
        total_points += 30
    elif worst_url_score >= 25:
        total_points += 16

    score = min(total_points, 100)
    level = "High" if score >= 55 else "Medium" if score >= 25 else "Low"
    grade = _grade(score)
    badge = _badge(score)

    if level == "High":
        summary = "Strong signs of a phishing or social engineering scam. Do not click links, reply, or share codes."
    elif level == "Medium":
        summary = "Contains suspicious pressure cues or unverified links. Confirm through an official app or phone number."
    else:
        summary = "Few classic phishing phrases detected. Always stay alert for unexpected requests."

    return {
        "score": score,
        "level": level,
        "grade": grade,
        "badge": badge,
        "summary": summary,
        "sender": sender_clean,
        "sender_findings": sender_findings,
        "tactics": tactics,
        "highlighted_terms": highlighted_terms,
        "extracted_urls": extracted_urls,
        "word_count": len(text.split()),
        "url_count": len(extracted_urls),
    }
