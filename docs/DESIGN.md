# Chibi Pac-Party: design

A standalone maze-chomp game made from scene 9 of JungleKit, *Chibi Pac-Party*. Round chibis bounce
through a confectionery maze, eat sweets and hug everyone they meet. Nobody is ever fought: the
"enemies" are gloomy little gremlins who need a hug, and a party cake gives you the courage to do it.

The look to match is the promo art in `JungleKit/docs/promo/*.jpg`: anime cel shading, ink outlines,
frosted walls with drips, a glossy checkered floor, golden sugar pellets, floating hearts.

## Rules

* **Goal.** Eat every sugar pellet, macaron and party cake in the maze.
* **Moving.** Along corridors, one direction at a time. A turn pressed early is remembered and taken at
  the next opening (buffer: until taken or replaced). Turning round is instant. Corners may be cut by up
  to 0.35 cells. Tunnel rows wrap around.
* **Friends.** Other chibis wander the maze. Touch one: a hug (250 points), and she joins your party line,
  trotting behind you along your exact path, 0.85 cells apart.
* **Party line = multiplier.** Every score is multiplied by 1 + friends in line.
* **Party line = protection.** Bumped by a gloomy: the last friend in line poofs away to a far corner and
  wanders again, you get 2 s of protection and the gloomy is stunned for 1.5 s. Bumped with nobody in
  line: a heart is lost, everybody goes back to the start (friends stay where they are), pellets stay eaten.
* **Hearts.** 3, shared. One more at every 20 000 points, up to 5.
* **Party cakes.** Four per maze, one near each corner. For `cakeTime` seconds gloomies turn shy, slow
  down to 55 % and run away. Touch a shy gloomy: a hug (200, 400, 800, 1600), it turns happy, floats
  home as a smiling bubble, and comes out gloomy again after 3 s. All of them on one cake: "GROUP HUG",
  3000 points. Eating a second cake resets time and chain.
* **Hug freeze.** During a hug the world stands still for 0.7 s (friend) or 0.45 s (gloomy) while the
  camera closes in. Phase `hug`.
* **Bonus treats.** Two per stage, after 35 % and 70 % of the pellets, at the treat spot, for 10 s. 500
  points; the chibi's favourite counts double. In solo play the second treat is always the favourite.
* **Bass drop.** When the music drops, the game calls `sim.musicDrop()`: a celebration cake (1000 points)
  lands on a random reachable floor cell 5 to 12 steps away from a player, for 12 s. Not more than
  one at a time and not within 20 s of the last.
* **Combo.** Bites less than 1.6 s apart build a combo. Every 50: + 500 points.
* **Sugar meter.** Pellet +1/55, macaron +5/55, treat +15/55. Full: the ability is ready, one button.
* **Points.** Pellet 10, macaron 50, party cake 100, friend hug 250, treat 500 (favourite 1000),
  celebration cake 1000. End of stage: 500 per friend in line, 1000 per heart left.
* **Stars (tour).** Stage cleared; every friend of the stage in line at the end; no heart lost.

### Abilities

| Chibi | Ability | Effect |
|---|---|---|
| Gemma | Bass Drop | shockwave: gloomies within 6 cells (straight distance) stunned for 4 s |
| Neon | Night Drive | 3 s at 1.7 × speed; gloomies do not touch her or her line; drops `trail` props for the look |
| Mini | Split Decision | a `decoy` stays for 6 s; gloomies target it instead of the players; whoever touches it is puzzled for 2 s |
| Dipsy | Deep Think | `worldSpeed` 0.4 for 5 s |
| Kimi | Long Context | for 5 s pellets and macarons within 5 open cells straight down every corridor are eaten, one ring of distance every 0.12 s |
| Chonk | Big Chonk | 4 s: huge, gloomies she touches are hugged as if on a cake (chain counts) |
| Inky | Ink Slick | for 5 s leaves an `ink` prop on every cell she leaves, each lasting 7 s; a gloomy that steps on one is stunned for 2.5 s and uses it up |
| Claude | Warm Glow | gloomies within 7 cells are `calm` for 6 s: they wander, touching them is a hug worth 200 and leaves them happy |

### Gloomies

They move like classic maze ghosts: at every cell they pick the open neighbour (never straight back)
closest to their target; ties in the order up, left, down, right. On a change of scatter / chase they turn round.

* **Oomi** (red) targets the nearest player.
* **Loopy** (pink) targets four cells ahead of the player.
* **Laggy** (cyan) lags: every 5 s or so it stops for 0.6 s (a loading ring spins above it; the gloomy
  stays touchable), then runs at 1.35 × speed for 1.6 s. Targets the point mirrored from Oomi through the player.
* **Slop** (orange) targets the player when more than 6 cells away, else its own corner.

They leave the nook one by one (0 s, 3 s, 7 s, 12 s after "go"). In two-player games each targets the
nearest running player.

### Modes

* **Party Tour**: 3 worlds with 4 stages each, unlocked in order, three stars per stage.
* **Endless Party**: generated mazes, the world changes every 2 mazes, tuning gets harder. High score.
* **Cozy Party**: no gloomies, no way to lose. Pellets and treats come back (as in JungleKit), all seven
  friends are about. Leave the controls alone for 12 s and the game plays itself: a screensaver.
* One player, or two on the same screen sharing hearts and score. Two players touching while neither is
  busy hug as well (250 points, at most every 20 s), without a freeze.

## Architecture

```
src/core/      types.ts (all contracts), roster.ts, themes.ts            <- read these first
src/sim/       pure, deterministic, no DOM and no three.js
src/render/    three.js; toon.ts is the shared look
src/audio/     music with beat maps written by JungleKit, synthesised effects
src/ui/        HTML and CSS over the canvas; input; saved games
src/game.ts    glue: owns the state machine and mirrors SimState into the scene every frame
electron/      desktop shell
dev/           preview pages for single modules (not part of the build)
```

### `src/sim`

```ts
// maze.ts
export interface MazeDef { id: string; name: string; rows: string[] }   // '#' wall '.' pellet 'o' cake 'm' macaron
                                                                        // ' ' bare floor 'P' start 'F' friend spot
                                                                        // 'T' treat spot 'G' nook '-' nook door
export function parseMaze(def: MazeDef): Maze
export function validateMaze(m: Maze): string[]                         // problems, [] = good
export function generateMaze(seed: number): Maze                        // always valid
export function isOpen(m: Maze, x: number, y: number): boolean          // walkable for chibis; wraps in tunnels
export function wrapX(m: Maze, x: number): number
// stages.ts
export interface StageDef { id: string; world: number; index: number; name: string; theme: ThemeId; maze: Maze; tuning: StageTuning }
export const TOUR: StageDef[]                                           // 12
export function endlessStage(n: number, seed: number): StageDef         // n = 0, 1, 2 ...
export function cozyStage(theme: ThemeId, seed: number): StageDef
// sim.ts
export class Sim {
  constructor(cfg: SimConfig)
  readonly state: SimState
  step(inputs: PlayerInput[]): void                                     // exactly SIM_DT
  drainEvents(): SimEvent[]
  musicDrop(): void
}
// bot.ts
export class Bot { constructor(seed: number); input(s: SimState, player: number): PlayerInput }
```

Mazes are 19 columns by 17 to 21 rows, mirrored left and right, corridors one cell wide, no dead ends,
no open 2 x 2 blocks, the border closed except for tunnels.

### `src/render`

```ts
// stage.ts      renderer, post-processing, lights, quality
export class Stage {
  constructor(canvas: HTMLCanvasElement, quality: Quality)
  readonly renderer: THREE.WebGLRenderer; readonly scene: THREE.Scene; readonly camera: THREE.PerspectiveCamera
  setTheme(theme: Theme): void          // lights, fog, bloom
  setQuality(q: Quality): void
  resize(width: number, height: number, dpr: number): void
  render(dt: number): void
}
// arena.ts      floor with reflection, walls, finials, nook; sky.ts: sky dome, clouds / skyline / moon, petals
export interface Arena { root: THREE.Object3D; update(t: number, dt: number, beat: BeatInfo, focus: THREE.Vector3): void; dispose(): void }
export function createArena(maze: Maze, theme: Theme, quality: Quality): Arena
export function createSky(theme: Theme, quality: Quality): Arena
// cameraRig.ts
export type CameraMode = 'close' | 'classic' | 'cinema' | 'showcase'
export class CameraRig {
  constructor(camera: THREE.PerspectiveCamera)
  mode: CameraMode
  shakeEnabled: boolean
  setMaze(w: number, h: number): void
  /** Focus points in world space; the first is the most important. `hug` 0..1 pulls in on hugAt. */
  update(dt: number, aspect: number, focus: THREE.Vector3[], hug: number, hugAt: THREE.Vector3 | null): void
  shake(amount: number): void
  snap(): void                          // jump to the wanted view, no easing
  readonly position: THREE.Vector3
}
// chibi/index.ts  a chibi stands on y = 0, body radius 0.42, looks along +Z at yaw 0
export interface Chibi { root: THREE.Group; setPose(p: ChibiPose): void; dispose(): void }
export function createChibi(id: CharId): Chibi
// items.ts
export interface PelletField { root: THREE.Object3D; sync(p: Uint8Array): void; eat(x: number, y: number): void; update(t: number, dt: number, beat: BeatInfo): void; dispose(): void }
export function createPelletField(maze: Maze, theme: Theme): PelletField
export interface TreatModel { root: THREE.Group; update(t: number, dt: number, left: number): void; dispose(): void }
export function createTreat(kind: TreatKind): TreatModel               // about 0.7 cells wide, giant_cake 1.0
// gloomy.ts
export interface GloomyPose { t: number; status: GloomyStatus; yaw: number; moving: boolean; /** shy and about to end: blink */ ending: boolean; lag: number }
export interface GloomyModel { root: THREE.Group; setPose(p: GloomyPose): void; dispose(): void }
export function createGloomy(kind: GloomyKind): GloomyModel
// fx.ts         particles, hearts, rings, floating words
export interface Fx {
  root: THREE.Object3D
  crumbs(at: THREE.Vector3, color: string, count: number): void
  confetti(at: THREE.Vector3, count: number): void
  hearts(at: THREE.Vector3, count: number): void
  ring(at: THREE.Vector3, color: string, radius: number, seconds: number): void
  puff(at: THREE.Vector3, color: string): void
  words(at: THREE.Vector3, text: string, color: string, size?: number): void
  update(dt: number, camera: THREE.Camera): void
  clear(): void
  dispose(): void
}
export function createFx(): Fx
// props.ts
export interface PropModel { root: THREE.Object3D; update(t: number, left: number, total: number): void; dispose(): void }
export function createProp(p: PropState): PropModel                    // ink puddle, light trail; decoys are chibis, made by game.ts
```

### `src/audio`

```ts
export class AudioEngine {
  constructor()
  unlock(): Promise<void>               // after the first key or click
  setVolumes(v: { master: number; music: number; sfx: number }): void   // 0..1
  play(track: TrackId, fadeSeconds?: number): Promise<void>             // cross-fades; loops without a seam
  stop(fadeSeconds?: number): void
  setMood(m: 'normal' | 'party' | 'think' | 'muffled'): void            // party cake, Deep Think, pause menu
  beat(): BeatInfo                      // call once per frame; from the beat map and the audio clock
  onDrop: (() => void) | null
  sfx(name: SfxName, o?: SfxOptions): void
  suspend(): void; resume(): void
  nowPlaying(): { title: string; key: string; bpm: number } | null
}
```

### `src/ui`

```ts
// save.ts      localStorage, versioned, survives broken data
export interface Settings { master: number; music: number; sfx: number; quality: Quality; camera: 'close' | 'classic'; shake: boolean; flashes: boolean; fullscreen: boolean }
export interface SaveData { settings: Settings; stars: Record<string, [boolean, boolean, boolean]>; best: Record<string, number>; endlessBest: { score: number; mazes: number; char: CharId } | null; lastChars: CharId[]; hugs: Record<CharId, number>; seenHelp: boolean }
export function loadSave(): SaveData; export function storeSave(s: SaveData): void
// input.ts     keyboard and gamepads
export class Input {
  constructor(target: Window)
  setPlayers(n: 1 | 2): void            // 1: arrows and WASD both steer P1, any pad too. 2: WASD + Space / arrows + Enter or right Shift; pads: first P1.. see file
  poll(): void                          // once per frame
  player(i: number): PlayerInput        // consumes the ability press
  anyActivity(): boolean                // since the last poll
  onNav: ((a: 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'pause' | 'camera' | 'fullscreen', player: number) => void) | null
  rumble(player: number, strong: number, ms: number): void
}
// ui.ts
export interface StartRequest { mode: Mode; chars: CharId[]; stage: number; theme: ThemeId }   // stage: index into TOUR; theme: for cozy
export interface UiHost {
  start(r: StartRequest): void
  resume(): void; restart(): void; next(): void; quitToTitle(): void
  portrait(id: CharId, expr: Expr): string          // image URL
  showcase(ids: (CharId | null)[]): void            // live 3D chibis behind the select screen; [] = none
  settings(s: Settings): void                       // apply and save
  sfx(name: SfxName, o?: SfxOptions): void
  canQuit: boolean; quit(): void
}
export interface HudInfo { mode: Mode; title: string; subtitle: string; theme: Theme; chars: CharId[]; friends: CharId[]; best: number }
export interface ResultsInfo { kind: 'clear' | 'over'; mode: Mode; result: StageResult; title: string; newBest: boolean; best: number; chars: CharId[]; hasNext: boolean; mazes: number; line: string }
export class Ui {
  constructor(root: HTMLElement, host: UiHost, save: SaveData)
  readonly screen: 'title' | 'mode' | 'chars' | 'stages' | 'worlds' | 'help' | 'settings' | 'credits' | 'hud' | 'pause' | 'results'
  title(): void
  hud(i: HudInfo): void
  update(s: SimState, dt: number): void             // HUD, every frame; must not touch the DOM when nothing changed
  event(e: SimEvent): void                          // banners: ready, go, party cake, group hug, combo
  speech(char: CharId, text: string): void          // small bubble with portrait, queued, 2.6 s
  track(title: string, key: string, bpm: number): void   // now playing, slides in and out
  pause(): void; results(r: ResultsInfo): void
  nav(a: string, player: number): void
}
```
