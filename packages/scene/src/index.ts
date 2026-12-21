export { brightness, createScene, type Light, type Scene, type SceneOptions } from "./scene.ts";
export { area, growWoods, random, type Polygon, type Woods, type WoodsOptions } from "./woods.ts";

/** The fire's colour, from the theme's accent. */
export const FIRELIGHT: [number, number, number] = [0.95, 0.6, 0.24];
/** A cold moon behind the cloud. */
export const MOONLIGHT: [number, number, number] = [0.42, 0.55, 0.66];
/** The killer's red, from the theme's blood. */
export const BLOODLIGHT: [number, number, number] = [0.77, 0.12, 0.16];
