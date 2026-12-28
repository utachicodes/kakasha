"""Deterministic primality tests for the PARI/GP isprime cross-check."""

import pytest
from sympy import isprime

from app.engines import _miller_rabin, pari_available, pari_op
from app.expr import ExpressionError

# Strong pseudoprimes to the first k prime bases (Sorenson-Webster / Sinclair
# tables). The 7-base witness 341550071728321 is issue #48.
STRONG_PSEUDOPRIMES = (
    2047,                   # base 2
    1373653,                # bases 2, 3
    25326001,               # bases 2, 3, 5
    3215031751,             # bases 2, 3, 5, 7
    2152302898747,          # bases 2, 3, 5, 7, 11
    3474749660383,          # bases 2, 3, 5, 7, 11, 13
    341550071728321,        # bases 2..17
    3825123056546413051,    # bases 2..23
    318665857834031151167461,  # bases 2..37 (first 12 prime bases)
)

PRIMES = (
    2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41,
    1000000007,
    2305843009213693951,       # 2^61 - 1
    999999999999999989,        # largest prime below 10^18
    18446744073709551557,      # largest prime below 2^64
)

NON_PRIMES = (
    0, 1, 4, 9, 25, 49, 121, 169,
    561, 1105, 1729,            # Carmichael numbers
    2**64 - 1,                  # 3 * 5 * 17 * 257 * 641 * 65537 * 6700417
)

# First 13 prime bases are deterministic up to (but not including) this number.
DETERMINISTIC_BOUND = 3317044064679887385961981


@pytest.mark.parametrize("n", STRONG_PSEUDOPRIMES)
def test_miller_rabin_rejects_strong_pseudoprimes(n):
    assert isprime(n) is False
    assert _miller_rabin(n) is False


@pytest.mark.parametrize("n", PRIMES)
def test_miller_rabin_accepts_primes(n):
    assert isprime(n) is True
    assert _miller_rabin(n) is True


@pytest.mark.parametrize("n", NON_PRIMES)
def test_miller_rabin_rejects_small_and_edge_composites(n):
    assert isprime(n) is False
    assert _miller_rabin(n) is False


def test_miller_rabin_refuses_inputs_beyond_deterministic_bound():
    with pytest.raises(ExpressionError):
        _miller_rabin(DETERMINISTIC_BOUND)


@pytest.mark.skipif(not pari_available(), reason="gp not installed")
@pytest.mark.parametrize(
    "n",
    (341550071728321, 3825123056546413051, 2, 3, 997,
     1000000007, 999999999999999989, 10**18, 2**64 - 1),
)
def test_pari_isprime_agrees_with_deterministic_check(n):
    out = pari_op("isprime", {"n": n})
    expected = isprime(n)
    assert out["verification_status"] == "exact_symbolic_verified"
    assert out["result"] is expected
    assert out["gp_output"] == ("1" if expected else "0")
    assert "deterministic" in out["evidence"]


@pytest.mark.skipif(not pari_available(), reason="gp not installed")
def test_pari_isprime_witness_from_issue_48():
    # 341550071728321 = 10670053 * 32010157, a strong pseudoprime to bases 2..17.
    out = pari_op("isprime", {"n": 341550071728321})
    assert out["result"] is False
    assert out["verification_status"] == "exact_symbolic_verified"
    assert out["evidence"] == (
        "GP isprime agrees with a deterministic Miller-Rabin check "
        "in Python using the first 13 prime bases (2..41), valid for n < 3.3e24"
    )
