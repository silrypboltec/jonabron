import os
import sys
import requests
from decimal import Decimal

wallet = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ethWallet")
if not wallet:
    print("Provide Wallet Address as Argument or Environment Variable 'ethWallet'.")
    sys.exit(1)

def eth_to_eur(eth_amount: Decimal) -> Decimal:
    url = (
        "https://cdn.jsdelivr.net/npm/"
        "@fawazahmed0/currency-api@latest/v1/currencies/eth.json"
    )
    response = requests.get(url, timeout=10)
    response.raise_for_status()
    rate = Decimal(str(response.json()["eth"]["eur"]))
    return eth_amount * rate


api_key = os.environ["etherscanApiKey"]
params = {
    "module": "account",
    "action": "balance",
    "address": wallet, # "0x100bD7c41631A7d76632D66Ef151eD92ea167FA3",
    "chainid": "1",
    "apikey": api_key,
}
response = requests.get(
    "https://api.etherscan.io/v2/api",
    params=params,
    timeout=10,
)
response.raise_for_status()

data = response.json()
if data.get("status") != "1":
    raise RuntimeError(f"Etherscan API error: {data.get('message')} — {data.get('result')}")

wei_value = int(data["result"])
eth_value = Decimal(wei_value) / Decimal(10**18)
euro_value = eth_to_eur(eth_value)

print(f"Ether: {eth_value}")
print(f"Euro:  €{euro_value:,.2f}")
