"use client";

import { Settings } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useLang } from "@/i18n/lang-context";
import { settingsCopy } from "@/i18n/copy/settings";

interface SettingsButtonProps {
  onOpen: () => void;
}

/**
 * The gear beside the search field, the one door to the settings panel.
 *
 * Only a button: the panel it opens is mounted once at the top of the map shell
 * (`SettingsSurface`), outside the tools card, which hides while a stop is open
 * at full height.
 */
export const SettingsButton = ({ onOpen }: SettingsButtonProps) => {
  const t = settingsCopy[useLang()];
  return (
    // `size="icon"` is `size-9`, and `InputGroup` — the search field next to it —
    // is `h-9`. They line up natively; anything added here to "match" the height
    // is what would break the match.
    <Button
      variant="outline"
      size="icon"
      onClick={onOpen}
      aria-label={t.title}
      title={t.title}
      // Solid over the map tiles in both themes — see the long note in
      // `components/map/index.tsx` for why the `dark:` copies are required and
      // not redundant with the plain classes.
      className="bg-card dark:bg-card dark:hover:bg-accent"
    >
      <Settings />
    </Button>
  );
};

export default SettingsButton;
