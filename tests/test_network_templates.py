"""Regression checks for the public Quantumult X network defaults."""

from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]


class QuantumultNetworkTests(unittest.TestCase):
    def setUp(self) -> None:
        text = (ROOT / "quantumult-x/profile/QuantumultX.conf").read_text(encoding="utf-8")
        self.general = text.split("[general]", 1)[1].split("[dns]", 1)[0]
        self.dns = text.split("[dns]", 1)[1].split("[policy]", 1)[0]

    def test_local_domains_use_system_dns_with_encrypted_default(self) -> None:
        local_domains = set(re.findall(r"^server\s*=\s*/([^/]+)/system\s*$", self.dns, re.MULTILINE))
        self.assertEqual(local_domains, {"*.edu.cn", "*.lan", "*.home.arpa"})
        self.assertIn("no-system", self.dns.splitlines())
        self.assertIn(
            "doh-server = https://doh.pub/dns-query, https://dns.alidns.com/dns-query",
            self.dns.splitlines(),
        )

    def test_real_ip_exceptions_preserve_existing_services_and_add_local_names(self) -> None:
        line = next(line for line in self.general.splitlines() if line.startswith("dns_exclusion_list ="))
        domains = [value.strip() for value in line.split("=", 1)[1].split(",")]
        self.assertEqual(len(domains), len(set(domains)))
        self.assertTrue({
            "*.10099.com.cn", "*.cmpassport.com", "*.jegotrip.com.cn", "*.icitymobile.mobi",
            "id6.me", "*.pingan.com.cn", "*.lan", "*.local", "*.home.arpa", "*.ts.net",
            "*.tailscale.com", "*.tailscale.io", "*.edu.cn",
        }.issubset(domains))

    def test_stun_is_not_globally_blocked_while_quic_policy_is_preserved(self) -> None:
        line = next(line for line in self.general.splitlines() if line.startswith("udp_drop_list ="))
        protocols = {value.strip() for value in line.split("=", 1)[1].split(",")}
        self.assertEqual(protocols, {"443", "QUIC"})


if __name__ == "__main__":
    unittest.main()
