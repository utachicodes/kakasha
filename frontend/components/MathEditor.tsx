"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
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
  const fieldRef = useRef<any>(null);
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
        const el: any = document.createElement("math-field");
        el.setAttribute("aria-label", ariaLabel || "Mathematical expression editor");
        el.value = initialRef.current;
        try {
          el.virtualKeyboardMode = "manual";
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
          el.executeCommand(["focus"]);
        } catch {
          /* noop */
        }
        const ok = el.insert ? el.insert(latex) : el.executeCommand(["insert", latex]);
        if (!ok) {
          try {
            el.executeCommand(["insert", latex]);
          } catch {
            /* noop */
          }
        }
        onChangeRef.current(el.getValue ? el.getValue("latex") : el.value || "");
      } else {
        onChangeRef.current((initialRef.current || "") + latex);
      }
    },
    focus() {
      fieldRef.current?.focus?.();
    },
    toggleVirtualKeyboard() {
      const vk: any = (window as any).mathVirtualKeyboard;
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
