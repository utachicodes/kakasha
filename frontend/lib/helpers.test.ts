import { afterEach, describe, expect, it, vi } from "vitest";
import {
  badgeClass,
  badgeLabel,
  loadJSON,
  masteryLevel,
  parseMatrix,
  saveJSON,
} from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubWindow(backing: Map<string, string>) {
  const storage = {
    getItem: vi.fn((key: string) => backing.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      backing.set(key, value);
    }),
  };
  vi.stubGlobal("window", { localStorage: storage });
  return storage;
}

describe("masteryLevel", () => {
  it("returns Not started when there are no attempts, whatever the score", () => {
    expect(masteryLevel(0, 0)).toBe("Not started");
    expect(masteryLevel(1, 0)).toBe("Not started");
    expect(masteryLevel(0.9, 0)).toBe("Not started");
  });

  it("returns Verified at the boundary score >= 1 with attempts >= 6", () => {
    expect(masteryLevel(1, 6)).toBe("Verified");
    expect(masteryLevel(1, 7)).toBe("Verified");
    expect(masteryLevel(1.5, 6)).toBe("Verified");
  });

  it("returns Proficient for score >= 1 below the Verified attempt boundary", () => {
    expect(masteryLevel(1, 5)).toBe("Proficient");
    expect(masteryLevel(1, 1)).toBe("Proficient");
    expect(masteryLevel(2, 3)).toBe("Proficient");
  });

  it("returns Familiar at the 0.7 boundary, even with many attempts", () => {
    expect(masteryLevel(0.7, 1)).toBe("Familiar");
    expect(masteryLevel(0.7, 6)).toBe("Familiar");
    expect(masteryLevel(0.99, 10)).toBe("Familiar");
  });

  it("returns Attempted just below 0.7 and at zero score", () => {
    expect(masteryLevel(0.69, 10)).toBe("Attempted");
    expect(masteryLevel(0.6, 6)).toBe("Attempted");
    expect(masteryLevel(0, 3)).toBe("Attempted");
  });
});

describe("badgeClass / badgeLabel", () => {
  it.each([
    ["exact_symbolic_verified", "badge exact", "exact symbolic verification"],
    ["numerically_checked", "badge numeric", "numerically checked (evidence, not a proof)"],
    ["formal_proof_verified", "badge formal", "formal proof verified (Lean kernel)"],
    ["unavailable", "badge unavailable", "unavailable"],
  ])("maps %s", (status, expectedClass, expectedLabel) => {
    expect(badgeClass(status)).toBe(expectedClass);
    expect(badgeLabel(status)).toBe(expectedLabel);
  });

  it.each([["unverified"], [""], ["unknown_status"], ["EXACT_SYMBOLIC_VERIFIED"]])(
    "falls back to unverified for %j",
    (status) => {
      expect(badgeClass(status)).toBe("badge unverified");
      expect(badgeLabel(status)).toBe("unverified");
    },
  );
});

describe("parseMatrix", () => {
  it("parses a regular matrix", () => {
    expect(parseMatrix("2,1\n0,3")).toEqual([
      ["2", "1"],
      ["0", "3"],
    ]);
  });

  it("returns a single empty row for empty input", () => {
    expect(parseMatrix("")).toEqual([[]]);
  });

  it("returns a single empty row for whitespace-only input", () => {
    expect(parseMatrix("   \n  ")).toEqual([[]]);
  });

  it("preserves ragged rows as-is", () => {
    expect(parseMatrix("1,2,3\n4\n5,6")).toEqual([["1", "2", "3"], ["4"], ["5", "6"]]);
  });

  it("trims whitespace around the input and around each cell", () => {
    expect(parseMatrix("  1 , 2 \n 3 , 4  ")).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("drops empty cells (trailing / repeated commas)", () => {
    expect(parseMatrix("1,,2,\n,3")).toEqual([["1", "2"], ["3"]]);
  });

  it("keeps a blank interior line as an empty row", () => {
    expect(parseMatrix("1,2\n\n3,4")).toEqual([["1", "2"], [], ["3", "4"]]);
  });

  it("parses a single cell", () => {
    expect(parseMatrix("42")).toEqual([["42"]]);
  });
});

describe("loadJSON", () => {
  it("returns the fallback when window is unavailable (node)", () => {
    const fallback = { a: 1 };
    expect(loadJSON("key", fallback)).toBe(fallback);
  });

  it("returns the fallback when the key is missing", () => {
    stubWindow(new Map());
    const fallback = ["x"];
    expect(loadJSON("missing", fallback)).toBe(fallback);
  });

  it("parses stored JSON", () => {
    stubWindow(new Map([["key", JSON.stringify({ solves: 3 })]]));
    expect(loadJSON("key", { solves: 0 })).toEqual({ solves: 3 });
  });

  it("returns the fallback for corrupt JSON", () => {
    stubWindow(new Map([["key", "{not json"]]));
    const fallback = { solves: 0 };
    expect(loadJSON("key", fallback)).toBe(fallback);
  });

  it("returns the fallback when storage throws", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {},
      },
    });
    const fallback = "en";
    expect(loadJSON("kakasha-lang", fallback)).toBe(fallback);
  });
});

describe("saveJSON", () => {
  it("does not throw when window is unavailable (node)", () => {
    expect(() => saveJSON("key", { a: 1 })).not.toThrow();
  });

  it("serializes the value into localStorage", () => {
    const backing = new Map<string, string>();
    const storage = stubWindow(backing);
    saveJSON("key", { a: 1 });
    expect(storage.setItem).toHaveBeenCalledWith("key", JSON.stringify({ a: 1 }));
    expect(backing.get("key")).toBe(JSON.stringify({ a: 1 }));
  });

  it("swallows storage errors (private mode)", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw new Error("quota exceeded");
        },
      },
    });
    expect(() => saveJSON("key", [1, 2])).not.toThrow();
  });
});
