"""Curriculum knowledge graph and capability registry.

Support levels are honest: a topic is "supported" only when this repository
ships a tested solver path for it. "experimental" means a partial engine
path exists. "unavailable" means no solver is claimed.
"""

TOPICS = [
    # id, title, level, prerequisites, support, description
    ("arithmetic", "Arithmetic", "foundations", [], "supported", "Integers, rationals, order of operations."),
    ("algebra", "Elementary algebra", "foundations", ["arithmetic"], "supported", "Polynomials, factoring, linear equations, simplification."),
    ("geometry", "Geometry", "foundations", ["arithmetic"], "unavailable", "No geometry solver is shipped in this release."),
    ("trigonometry", "Trigonometry", "foundations", ["algebra"], "experimental", "Symbolic trig expressions can be simplified and differentiated; no dedicated trig solver."),
    ("discrete-math", "Discrete mathematics", "foundations", ["arithmetic"], "experimental", "Exact integer arithmetic is available; combinatorics generators are partial."),
    ("logic", "Mathematical logic", "foundations", [], "unavailable", "No logic solver is shipped in this release."),
    ("calculus-1", "Calculus I: limits and derivatives", "undergraduate", ["algebra", "trigonometry"], "supported", "Limits, differentiation, product and chain rules with checked results."),
    ("calculus-2", "Calculus II: integrals and series", "undergraduate", ["calculus-1"], "supported", "Indefinite integration including traced integration by parts; series are not yet supported."),
    ("calculus-3", "Calculus III: multivariable calculus", "undergraduate", ["calculus-2"], "experimental", "Partial derivatives of multivariate expressions are computable with SymPy; the derivation tracer is single-variable."),
    ("linear-algebra", "Linear algebra", "undergraduate", ["algebra"], "supported", "Determinant, inverse, rank, eigenvalues with exact residual checks."),
    ("ode", "Ordinary differential equations", "undergraduate", ["calculus-2"], "experimental", "Constant coefficient and separable equations can be attempted with SymPy dsolve via the API in a later release."),
    ("probability", "Probability theory", "undergraduate", ["discrete-math", "calculus-2"], "supported", "Binomial probabilities computed exactly with rational arithmetic."),
    ("statistics", "Mathematical statistics", "undergraduate", ["probability"], "experimental", "Basic exact quantities only in this release."),
    ("numerical-analysis", "Numerical analysis", "undergraduate", ["calculus-1"], "experimental", "Numeric cross-checks with stated tolerances; no published numeric solver claims."),
    ("optimization", "Optimization", "undergraduate", ["calculus-1"], "unavailable", "No optimizer is shipped in this release."),
    ("number-theory", "Number theory", "advanced undergraduate", ["discrete-math"], "supported", "Exact integer arithmetic, Diophantine search, and abc triple search in the research lab."),
    ("real-analysis", "Real analysis", "advanced undergraduate", ["calculus-2"], "experimental", "Limit computations are supported; epsilon-delta proof checking is not."),
    ("complex-analysis", "Complex analysis", "advanced undergraduate", ["calculus-3", "real-analysis"], "unavailable", "No complex analysis solver is shipped in this release."),
    ("abstract-algebra", "Abstract algebra", "advanced undergraduate", ["linear-algebra", "number-theory"], "unavailable", "GAP adapter is specified but GAP is not bundled in this release."),
    ("measure-theory", "Measure theory", "graduate", ["real-analysis"], "unavailable", "On the roadmap; no solver claimed."),
    ("functional-analysis", "Functional analysis", "graduate", ["real-analysis", "linear-algebra"], "unavailable", "On the roadmap; no solver claimed."),
    ("topology", "Topology", "graduate", ["real-analysis"], "unavailable", "On the roadmap; no solver claimed."),
    ("differential-geometry", "Differential geometry", "graduate", ["calculus-3"], "unavailable", "On the roadmap; no solver claimed."),
    ("algebraic-topology", "Algebraic topology", "graduate", ["topology"], "unavailable", "On the roadmap; no solver claimed."),
    ("algebraic-geometry", "Algebraic geometry", "graduate", ["abstract-algebra"], "unavailable", "On the roadmap; no solver claimed."),
    ("category-theory", "Category theory", "graduate", ["abstract-algebra", "set-theory"], "unavailable", "On the roadmap; no solver claimed."),
    ("set-theory", "Set theory", "foundations", [], "unavailable", "On the roadmap; no solver claimed."),
    ("analytic-number-theory", "Analytic number theory", "research", ["number-theory", "complex-analysis"], "experimental", "Computational experiments only; observations are labelled as observations."),
    ("elliptic-curves", "Elliptic curves", "research", ["algebraic-geometry", "number-theory"], "unavailable", "PARI/GP adapter is specified but not bundled in this release."),
]


def curriculum_graph():
    return {
        "topics": [
            {
                "id": tid,
                "title": title,
                "level": level,
                "prerequisites": prereqs,
                "support": support,
                "description": desc,
            }
            for tid, title, level, prereqs, support, desc in TOPICS
        ]
    }


def topic(topic_id: str):
    for tid, title, level, prereqs, support, desc in TOPICS:
        if tid == topic_id:
            return {
                "id": tid,
                "title": title,
                "level": level,
                "prerequisites": prereqs,
                "support": support,
                "description": desc,
            }
    return None


def recommend_next(mastery: dict) -> list:
    """Recommend topics whose prerequisites look mastered but which are weak."""
    recs = []
    for tid, title, level, prereqs, support, desc in TOPICS:
        weak = mastery.get(tid, {}).get("score", 1.0) < 0.8
        prereqs_ok = all(
            mastery.get(p, {}).get("score", 0.0) >= 0.6 or p not in mastery for p in prereqs
        ) if prereqs else True
        has_data = tid in mastery
        if has_data and weak and prereqs_ok:
            recs.append({"id": tid, "title": title, "reason": "recent score below 80 percent"})
    return recs[:5]
