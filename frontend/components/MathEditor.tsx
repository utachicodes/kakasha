"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { MathfieldElement, VirtualKeyboardInterface } from "mathlive";
import "mathlive/fonts.css";

export type MathEditorHandle = {
  insert: (latex: string) => void;
  focus: () => void;
  toggleVirtualKeyboard: () => void;
};

type Props = {
  initialValue: string;
  value: string;
  onChange: (latex: string) => void;
  ariaLabel?: string;
};

/**
 * MathLive math-field wrapper. Falls back to a plain textarea holding LaTeX
 * source if the MathLive bundle cannot load, so input is never blocked.
 */
const MathEditor = forwardRef<MathEditorHandle, Props>(function MathEditor(
  { initialValue, value, onChange, ariaLabel },
  ref
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<MathfieldElement | null>(null);
  const initialRef = useRef(initialValue);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("mathlive")
      .then(() => {
        if (cancelled || !hostRef.current) return;
        // mathlive's types do not augment HTMLElementTagNameMap for
        // "math-field", so createElement returns HTMLElement; the dynamic
        // import above registers MathfieldElement for that tag.
        const el = document.createElement("math-field") as MathfieldElement;
        el.setAttribute("aria-label", ariaLabel || "Mathematical expression editor");
        el.value = initialRef.current;
        try {
          // Renamed from virtualKeyboardMode in mathlive 0.111.
          el.mathVirtualKeyboardPolicy = "manual";
        } catch {
          /* older/newer API differences are non-fatal */
        }
        el.addEventListener("input", () => {
          try {
            onChangeRef.current(el.getValue("latex"));
          } catch {
            onChangeRef.current(el.value || "");
          }
        });
        hostRef.current.appendChild(el);
        fieldRef.current = el;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // Mount once; later value syncs happen in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes (palette-level resets, mode switches)
  // without clobbering the caret while the user is typing in the field.
  useEffect(() => {
    const el = fieldRef.current;
    if (!el || failed) return;
    try {
      const current = el.getValue("latex");
      if (current !== value && document.activeElement !== el) {
        el.value = value;
      }
    } catch {
      /* field not ready yet */
    }
  }, [value, failed, ready]);

  useImperativeHandle(ref, () => ({
    insert(latex: string) {
      const el = fieldRef.current;
      if (el) {
        try {
          // "focus" is not a mathlive Selector; MathfieldElement.focus()
          // is the typed equivalent.
          el.focus();
        } catch {
          /* noop */
        }
        const ok = el.insert(latex);
        if (!ok) {
          try {
            el.executeCommand(["insert", latex]);
          } catch {
            /* noop */
          }
        }
        onChangeRef.current(el.getValue("latex"));
      } else {
        onChangeRef.current((initialRef.current || "") + latex);
      }
    },
    focus() {
      fieldRef.current?.focus();
    },
    toggleVirtualKeyboard() {
      // mathlive augments Window with mathVirtualKeyboard, but it is only
      // present after the dynamic import loads, hence possibly undefined.
      const vk: VirtualKeyboardInterface | undefined = window.mathVirtualKeyboard;
      if (vk) {
        if (vk.visible) vk.hide();
        else vk.show();
      }
    },
  }));

  if (failed) {
    return (
      <textarea
        aria-label={ariaLabel || "Mathematical expression (LaTeX source)"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        style={{ fontFamily: "ui-monospace, monospace" }}
      />
    );
  }

  return <div ref={hostRef} className="mathlive-host" aria-label={ariaLabel} />;
});

export default MathEditor;
