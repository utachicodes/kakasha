import Mathlib

theorem kakasha_add_comm (a b : Nat) : a + b = b + a := by omega

theorem kakasha_square_nonneg (x : Real) : 0 <= x * x := mul_self_nonneg x
