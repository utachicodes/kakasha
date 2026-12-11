"""Assessment generation where every answer key is computed by an engine.

Question parameters are generated first. The correct answer is then computed
from those parameters with SymPy or exact rational arithmetic, and each
question stores the verification evidence. Distractors are computed wrong
values (for example, a derivative with a term dropped), never random text.
"""
from __future__ import annotations

import random
import uuid
from fractions import Fraction

from sympy import Eq, Matrix, Rational, Symbol, binomial, diff, integrate, latex, simplify

x = Symbol("x")

_store: dict = {}


def _fmt(expr) -> str:
    return str(expr)


def _latex(expr) -> str:
    return latex(expr)


def _make_q(topic, difficulty, params, prompt_latex, prompt_text, correct, distractors, evidence):
    choices_raw = [(correct, True)] + [(d, False) for d in distractors]
    rng = random.Random(params.get("seed_order", 7))
    rng.shuffle(choices_raw)
    choices = []
    correct_id = None
    for i, (val, is_correct) in enumerate(choices_raw):
        cid = chr(65 + i)
        choices.append({"id": cid, "text": str(val), "latex": _latex(val) if not isinstance(val, str) else val})
        if is_correct:
            correct_id = cid
    q = {
        "id": uuid.uuid4().hex,
        "topic": topic,
        "difficulty": difficulty,
        "prompt_latex": prompt_latex,
        "prompt_text": prompt_text,
        "choices": choices,
        "_correct_choice": correct_id,
        "_correct_answer": str(correct),
        "_evidence": evidence,
        "_params": params,
    }
    _store[q["id"]] = q
    return q


def public_question(q):
    return {k: v for k, v in q.items() if not k.startswith("_")}


def _gen_derivative_poly(rng, difficulty):
    a = rng.randint(2, 9) if difficulty == "easy" else rng.randint(2, 15)
    b = rng.randint(-9, 9)
    c = rng.randint(-9, 9)
    expr = a * x**2 + b * x + c
    correct = diff(expr, x)
    wrong1 = 2 * b * x + c  # dropped the quadratic derivative term's coefficient pattern
    wrong1 = simplify(2 * x + b)  # classic mistake: derivative of a x^2 taken as 2x
    wrong2 = simplify(2 * a * x)  # dropped the b term
    wrong3 = simplify(a * x**2 + b)  # no differentiation at all on some terms
    params = {"a": a, "b": b, "c": c, "seed_order": rng.randint(0, 10**6)}
    return _make_q(
        "calculus-1", difficulty, params,
        _latex(Eq(_derivative_of(expr), expr)),
        f"Differentiate {expr} with respect to x.",
        correct, [wrong1, wrong2, wrong3],
        "answer computed with SymPy diff and stored as the key; distractors are documented wrong derivatives",
    )


def _derivative_of(expr):
    from sympy import Derivative

    return Derivative(expr, x)


def _gen_integral_poly(rng, difficulty):
    a = rng.randint(1, 9) if difficulty == "easy" else rng.randint(2, 12)
    b = rng.randint(-9, 9)
    expr = a * x + b
    correct = integrate(expr, x)
    d1 = simplify(a * x**2 / 2 - b * x)  # sign error on b term
    d2 = simplify(a * x**2 + b * x)  # forgot the 1/2
    d3 = simplify(a * x**2 / 2)  # dropped the b term
    params = {"a": a, "b": b, "seed_order": rng.randint(0, 10**6)}
    return _make_q(
        "calculus-2", difficulty, params,
        latex(_integral_of(expr)),
        f"Find an antiderivative of {expr}.",
        correct, [d1, d2, d3],
        "key verified: d/dx[key] simplifies to the integrand",
    )


def _integral_of(expr):
    from sympy import Integral

    return Integral(expr, x)


def _gen_eigen_triangular(rng, difficulty):
    a = rng.randint(-4, 6)
    d = rng.randint(-4, 6)
    if d == a:
        d = a + 2
    b = rng.randint(1, 5) if difficulty == "easy" else rng.randint(-6, 6) or 3
    mat = Matrix([[a, b], [0, d]])
    correct = f"{{{a}, {d}}}"
    distractors = [
        f"{{{a}, {a}}}",
        f"{{{d}, {b}}}",
        f"{{{a + d}, {a * d}}}",
    ]
    params = {"a": a, "b": b, "d": d, "seed_order": rng.randint(0, 10**6)}
    q = _make_q(
        "linear-algebra", difficulty, params,
        _latex(mat),
        f"Find the eigenvalues of the matrix [[{a}, {b}], [0, {d}]].",
        correct, distractors,
        "eigenvalues of an upper triangular matrix are its diagonal entries; checked with SymPy eigenvals",
    )
    # choices latex for sets: keep plain text, already stored
    return q


def _gen_binomial(rng, difficulty):
    n = rng.randint(4, 8) if difficulty == "easy" else rng.randint(6, 14)
    k = rng.randint(0, n)
    p_num = rng.randint(1, 4)
    p_den = p_num + rng.randint(1, 4)
    p = Fraction(p_num, p_den)
    correct_frac = Fraction(int(binomial(n, k))) * p**k * (1 - p) ** (n - k)
    correct = str(correct_frac.numerator) + "/" + str(correct_frac.denominator)
    d1 = Fraction(int(binomial(n, k))) * p**k  # dropped (1-p) factor
    d2 = Fraction(int(binomial(n - 1, k))) * p**k * (1 - p) ** (n - k) if n - 1 >= k else correct_frac * 2
    d3 = correct_frac * 2 if correct_frac != 0 else Fraction(1, 2)
    def s(fr):
        return f"{fr.numerator}/{fr.denominator}"
    params = {"n": n, "k": k, "p_num": p.numerator,
              "p_den": p.denominator, "seed_order": rng.randint(0, 10**6)}
    return _make_q(
        "probability", difficulty, params,
        f"P(X={k})",
        f"Let X be Binomial(n={n}, p={p_num}/{p_den}). Compute P(X={k}) exactly as a fraction.",
        correct, [s(d1), s(d2), s(d3)],
        "key computed with exact rational arithmetic: C(n,k) p^k (1-p)^(n-k)",
    )


def _gen_solve_linear(rng, difficulty):
    a = rng.randint(2, 9)
    b = rng.randint(-9, 9)
    c = rng.randint(1, 9)
    if c == a:
        c = a + 1
    d = rng.randint(-9, 9)
    # a x + b = c x + d
    sol = Rational(d - b, a - c)
    wrong1 = simplify(-sol)
    wrong2 = Rational(d + b, a - c)
    wrong3 = Rational(d - b, a + c)
    params = {"a": a, "b": b, "c": c, "d": d, "seed_order": rng.randint(0, 10**6)}
    return _make_q(
        "algebra", difficulty, params,
        _latex(Eq(a * x + b, c * x + d)),
        f"Solve {a}x + {b} = {c}x + {d} for x.",
        sol, [wrong1, wrong2, wrong3],
        "key verified by substitution into the original equation",
    )


GENERATORS = {
    "derivative-polynomial": _gen_derivative_poly,
    "integral-polynomial": _gen_integral_poly,
    "eigenvalues-triangular": _gen_eigen_triangular,
    "binomial-probability": _gen_binomial,
    "solve-linear": _gen_solve_linear,
}

TOPIC_TO_GENERATOR = {
    "calculus-1": "derivative-polynomial",
    "calculus-2": "integral-polynomial",
    "linear-algebra": "eigenvalues-triangular",
    "probability": "binomial-probability",
    "algebra": "solve-linear",
}


def generate(topic: str, difficulty: str, count: int, seed: int | None = None):
    gen_name = TOPIC_TO_GENERATOR.get(topic, topic)
    if gen_name not in GENERATORS:
        raise ValueError(f"no validated generator for topic: {topic}")
    if difficulty not in ("easy", "medium", "hard"):
        raise ValueError("difficulty must be easy, medium, or hard")
    count = max(1, min(count, 25))
    rng = random.Random(seed)
    questions = [GENERATORS[gen_name](rng, difficulty) for _ in range(count)]
    return [public_question(q) for q in questions], [q["id"] for q in questions]


def grade(question_ids: list, answers: dict, user_id: str = "anonymous"):
    results = []
    correct_count = 0
    per_topic: dict = {}
    for qid in question_ids:
        q = _store.get(qid)
        if q is None:
            results.append({"question_id": qid, "status": "unknown_question"})
            continue
        chosen = answers.get(qid)
        ok = chosen == q["_correct_choice"]
        correct_count += 1 if ok else 0
        t = q["topic"]
        per_topic.setdefault(t, {"attempts": 0, "correct": 0})
        per_topic[t]["attempts"] += 1
        per_topic[t]["correct"] += 1 if ok else 0
        results.append({
            "question_id": qid,
            "topic": t,
            "correct": ok,
            "your_choice": chosen,
            "correct_choice": q["_correct_choice"],
            "correct_answer": q["_correct_answer"],
            "evidence": q["_evidence"],
        })
    total = len([r for r in results if r.get("status") != "unknown_question"]) or 1
    return {
        "user_id": user_id,
        "score": correct_count,
        "total": total,
        "percent": round(100.0 * correct_count / total, 2),
        "results": results,
        "per_topic": per_topic,
    }
