import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";

import { useMediaQuery } from "~/hooks/useMediaQuery";

/**
 * The composer's send, stop and dictation buttons, moved from the footer into the text field on
 * the field's line, so the footer keeps only the model controls. Phones keep T3 Code's footer.
 */
export function FieldActions({ children }: { readonly children: ReactNode }) {
  const phone = useMediaQuery("max-sm");
  const [slot, setSlot] = useState<Element | null>(null);
  return (
    <>
      <span
        hidden
        ref={(anchor) => {
          setSlot(
            anchor
              ?.closest("[data-chat-composer-surface]")
              ?.querySelector("[data-chat-composer-field-actions]") ?? null,
          );
        }}
      />
      {slot !== null && !phone ? createPortal(children, slot) : children}
    </>
  );
}
