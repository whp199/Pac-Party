# Chibi kit: how to add a character

A character is one file, `src/render/chibi/<id>.ts`, that exports a `ChibiSpec` (see `kit.ts`) and is listed
in `index.ts`. `gemma.ts` and `claude.ts` are good examples to start from. `plainSpec(...)` in `plain.ts` makes
a simple stand-in for a character whose own file is not written yet.

```ts
export const neon: ChibiSpec = {
  skin, skinShade,            // face colour, and the same in the shade of the hair
  ink,                        // outline: a very dark version of the main colour, never pure black
  rim, hairShade,             // light on the silhouette; tint that is multiplied into hair creases
  bodyGloss, mouth,           // optional: 0..1 (default 0.2); { deep, inner, tongue }
  face: { ... },              // eyes, brows, blush, closed mouth: FaceStyle in face.ts
  cloth(p) { ... },           // paints clothes on the ball: BodyPainter in cloth.ts
  parts(b) { ... },           // sculpts hair, accessories, arms, feet: ModelBuilder in model.ts
};
```

## Coordinates

* Everything is in **R units**: body radius 1, middle of the body at (0, 0, 0). The kit scales by 0.42.
* +Z is where she looks, +Y is up, **+X is the right side of the picture** (when you look at her face).
* The body has radii (1.04, 0.96, 1). The ground is at **y = -1.1**; keep hair above y = -1.0.
* `sph(az, el, r)`: point by azimuth (0 front, 90 right, 180 back), elevation and distance in degrees and R.
  `front(x, y, r)`: point seen at (x, y) from the front. `frame(at, normal)`: matrix for a bow or a badge.
  `both((m, side) => ...)`: builds a part on both sides; pass every point through `m`.
* Landmarks: eyes at x = 0.345, y = 0.035, about 0.32 wide; brows y = 0.2 to 0.27; closed mouth y = -0.17;
  blush x = 0.5, y = -0.13; collar about y = -0.5 in the middle and y = -0.1 at the sides (elevation -31 and -5).

## Layers, from the face outwards

| r | what |
|---|---|
| 1.00 | body: skin, clothes, face. Painted, no geometry, so nothing can flicker |
| 1.03 to 1.08 | fringe. Keep it this close: the game camera looks down by 35 degrees relative to the face, and a fringe that stands off covers the eyes. **Tips not lower than elevation 12** (y = 0.21) between azimuth -35 and 35 |
| 1.05 to 1.09 | cheek locks at azimuth 40 to 50, may reach down to y = -0.12 |
| 1.10 and more | side and back hair, scarves, collars, hats |

Start with `b.scalp(hairline, look)`, a shell that closes the head (`range` splits it for two hair colours),
then lay locks over it. Alternate `r` by about 0.014 between neighbouring locks: the ink line between two
locks only appears where one lies above the other. The line is an inverted hull; draw order never matters.

## Parts

* `b.lock(path, shape, look)` is the work-horse: root first. `w` = half width; `tip: 0` pointed, `round: true`
  like a finger; `belly` = where it is widest; `taper` 1.2 thin point .. 3 full to the end. More `segs` for curves
  (22 for a wave), 5 `sides` where nobody looks closely. Hide roots under a neighbour or start at r = 0.95.
* Also `ball`, `lathe`, `cord` (closed = ring, thin = glasses), `bow`, `plate` (flat print), `arms`, `feet`.
* Surfaces (`look.kind`): `hair` gets strands, dark edges and the jagged ring of light at the crown (`hi` = its
  colour, `strands` 0..1); `plain` has a sugar highlight (`gloss`; use 0 to 0.1 on large dark things); `stripes`
  and `knit` alternate `color` and `hi` `count` times along the part. `root` and `tip` are gradient colours.
  `glow` 0..1 shines by itself (neon ribbons). `ink: 0` removes the outline.
* Motion is done by the shader, just say how: `sway` 0.4 to 1 for hanging or trailing hair (`swayFrom` = where
  it starts to move, `wave` = extra flutter for ribbons, 0.05 to 0.15), it trails when running and slides around the body.
  `bone: 'jaw'` for everything that sits on the clothes in front (bow, bell, collar): it rides down with the chin
  when the mouth opens. `bone: 'ray'` breathes in and out. Arms and feet are set up by `b.arms` and `b.feet`.

## Clothes and face

* `BodyPainter.around([[az, el], ...])` makes a smooth line around the ball; `between(line, null, fill)` paints
  everything below it. `path([[x, y], ...])` draws shapes as you see them from the front. The canvas starts as
  shaded skin. What is painted below the mouth is pushed down when the mouth opens; that is intended.
* Face details beyond `FaceStyle` go in `face.extra(ctx, expr)`, in R units with y up (use small line widths, 0.01 to 0.02).

## Budget and checking

* About 15 000 triangles with outlines and mouth: about **5 200 in `parts`**. Two passes, so every triangle
  counts twice. The preview prints the total. No extra meshes, materials or textures.
* Colours are plain sRGB hex. 40 % of the light does not depend on the scene, so palettes stay true in the dark.

```
node tools/shot.mjs "dev/chibi.html?id=neon" out.png --size 900x900
?expr=all   ?mouths=1   ?yaws=1   ?view=play&yaws=1&run=1&mouth=0.7   ?pair=1&id=neon,mini   ?portrait=1   &theme=neon_arcade
```

Look at her from the front next to `JungleKit/docs/promo/pac_party_sticker_sheet.jpg`, from behind (players see the back when walking
north), from the side with an open mouth, and at game size. In `lean`, positive means towards +X.
