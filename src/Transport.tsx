import { ButtonGroup, type GroupedButton } from "./ButtonGroup";
import { roundButtonStyle } from "./chrome";
import { SPEEDS } from "./playback";
import type { Theme } from "./settings";

/** The round button playing and pausing the run. */
export function PlayButton({ playing, onPlaying, theme }: {
  playing: boolean;
  onPlaying: (playing: boolean) => void;
  theme: Theme;
}) {
  return (
    <button
      type="button"
      aria-label={playing ? "pause" : "play"}
      onClick={() => onPlaying(!playing)}
      style={{ ...roundButtonStyle(theme, "2.6rem", true), border: 0 }}
    >
      <svg viewBox="0 0 24 24" width="1.3rem" height="1.3rem" aria-hidden fill="currentColor">
        <path d={playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M8 5v14l11-7z"} />
      </svg>
    </button>
  );
}

/** The playback speeds, and a switch playing backwards at any of them. */
export function SpeedButtons({ speed, onSpeed, theme, compact }: {
  speed: number;
  onSpeed: (speed: number) => void;
  theme: Theme;
  /** Whether there is little room, as on a phone. */
  compact: boolean;
}) {
  const direction = speed < 0 ? -1 : 1;
  const backwards: GroupedButton = {
    label: "◀",
    title: "play backwards",
    pressed: direction < 0,
    onClick: () => onSpeed(-speed),
  };
  const speeds = SPEEDS.filter((choice) => choice > 0).map((choice) => ({
    label: `${choice}×`,
    pressed: choice === Math.abs(speed),
    onClick: () => onSpeed(direction * choice),
  }));
  return (
    <ButtonGroup
      label="speed"
      buttons={[backwards, ...speeds]}
      theme={theme}
      compact={compact}
    />
  );
}
