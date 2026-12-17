# Build a 3D Cyberpunk Tower Defense Game — NEON DEFENSE

Create a polished, fully playable **3D cyberpunk tower defense game** called **NEON DEFENSE**, using TypeScript, Three.js, React, and Vite.

The game should feel like a premium indie strategy game, featuring a futuristic neon-lit city, intelligent enemy waves, upgradeable defensive towers, explosions, and engaging strategic gameplay.

The final result must be a **working interactive game, not just a visual demo or mockup**.

## 1. Visual Design

Create a visually stunning cyberpunk environment featuring:

- A futuristic city at night with skyscrapers, holographic billboards, neon signs, and animated advertisements.
- Dark metallic architecture with glowing cyan, magenta, purple, and electric blue highlights.
- A detailed 3D battlefield with elevated roads, intersections, and designated tower placement locations.
- Atmospheric fog, glowing particles, animated lights, and emissive materials.
- A stylish isometric camera with smooth zoom, rotation, and panning.
- Visually distinctive enemy robots and defensive towers.
- Explosions, laser beams, muzzle flashes, electrical arcs, and projectile trails.

Use procedural geometry and materials where possible rather than requiring external 3D models.

Prioritize consistent art direction and visual polish.

## 2. Core Gameplay

The player must defend a central power reactor against incoming waves of enemy robots.

**Game mechanics:**
- Enemies spawn at designated entry points and navigate along roads toward the reactor.
- Players earn credits by destroying enemies.
- Players spend credits to construct defensive towers at valid locations.
- Towers automatically detect, target, and attack enemies within range.
- Enemies become progressively stronger as waves advance.
- The reactor has 20 HP. Each enemy that reaches it reduces its health.
- The game ends when the reactor reaches zero HP.
- Survive 20 waves to achieve victory.

Implement a balanced economy where tower placement, upgrades, and resource management matter.

## 3. Tower Types

Implement five distinct tower types, each with unique visual designs and attack mechanics.

**Laser Turret**
- Rapid-fire energy weapon.
- High attack speed but moderate damage.
- Effective against fast-moving enemies.
- Cyan laser projectiles.

**Missile Launcher**
- Slow-firing weapon with large splash damage.
- Effective against groups.
- Homing missiles with smoke trails and explosions.

**Tesla Coil**
- Fires electrical arcs that chain between nearby enemies.
- Excellent crowd control.
- Purple lightning effects.

**Railgun**
- Fires powerful penetrating shots.
- High damage, slow attack speed.
- Can damage multiple enemies in a straight line.
- Bright magenta projectile trails.

**Cryo Tower**
- Slows enemy movement within its attack radius.
- Deals minor damage.
- Ice-blue particle effects and a visible freezing effect.

Each tower should have three upgrade levels that improve damage, range, attack speed, or special abilities.

## 4. Enemy Types

Create five enemy variants:

1. **Scout Drone:** Small, fast, low health.
2. **Assault Bot:** Balanced speed, armor, and health.
3. **Heavy Mech:** Slow, heavily armored, high health.
4. **Shield Drone:** Protected by an energy shield that absorbs damage.
5. **Boss Mech:** Massive enemy with unique attacks, appearing every five waves.

Give enemies distinct silhouettes, animations, health bars, movement speeds, and destruction effects.

Enemies must follow valid paths toward the reactor without getting stuck.

## 5. Player Interaction

Implement intuitive mouse and keyboard controls.

- Left-click a tower location to open the construction menu.
- Select a tower to build it if sufficient credits are available.
- Click an existing tower to view stats, upgrades, and selling options.
- Show a translucent range indicator when selecting towers.
- Highlight valid tower placement locations.
- Right-click or press Escape to cancel construction.
- Mouse wheel to zoom the camera.
- Right-click drag to rotate the camera.
- WASD to pan across the battlefield.

Support smooth camera transitions and responsive interactions.

## 6. UI and HUD

Create a sleek cyberpunk interface featuring:

- Current credits.
- Reactor health.
- Current wave and total waves.
- Remaining enemy count.
- Wave countdown timer.
- Start Wave button.
- Pause / Resume button.
- Game speed controls (1x, 2x, 3x).
- Tower construction menu with prices.
- Tower upgrade and selling panel.
- Main menu, settings menu, victory screen, and game-over screen.

Use futuristic typography, dark translucent panels, glowing borders, and subtle interface animations.

Display damage numbers, credit rewards, and warning indicators during gameplay.

## 7. Wave System and Difficulty

Implement 20 handcrafted or procedurally defined waves.

- Early waves teach tower placement and basic strategy.
- Middle waves introduce armored and shielded enemies.
- Later waves feature mixed enemy formations requiring diverse tower combinations.
- Every fifth wave includes a boss.
- Balance enemy health, speed, credits, and tower costs to create meaningful strategic decisions.

Players should be able to start the next wave manually after completing the previous one.

## 8. Technical Architecture

Use:
- TypeScript
- Three.js for 3D rendering
- React for HUD and menus
- Vite for development and bundling
- Web Audio API for procedural sound effects

Separate the major systems into reusable modules:
- Game engine and update loop
- Rendering and scene management
- Enemy spawning and wave management
- Enemy pathfinding
- Tower placement and targeting
- Projectiles and damage calculations
- Upgrade and economy systems
- UI state and game progression

Use delta-time-based movement and animation.

Optimize performance through object pooling, efficient scene updates, and appropriate geometry reuse.

Aim for smooth 60 FPS gameplay on a modern desktop browser.

## 9. Additional Polish

If time permits, add:
- Animated rain and wet streets with neon reflections.
- Camera shake during large explosions.
- A minimap displaying enemy positions.
- Floating holographic tower placement previews.
- Combo bonuses for rapid enemy eliminations.
- Unlockable tower upgrades.
- Local high-score saving.
- Background cyberpunk electronic music.
- A short cinematic camera flyover when starting a new game.

## 10. Development and Testing

Build the project iteratively.

**Phase 1:** Create a playable vertical slice with one map, one tower, one enemy, and a working wave system.

**Phase 2:** Implement all tower types, enemy types, upgrades, and economy mechanics.

**Phase 3:** Add the cyberpunk environment, advanced effects, polished interface, and sound.

**Phase 4:** Balance gameplay, optimize performance, and test all core mechanics.

Test the game to ensure:
- Towers correctly acquire and attack targets.
- Enemies reliably reach the reactor.
- Projectiles and special attacks deal appropriate damage.
- Resources are awarded and deducted correctly.
- Upgrades and selling work properly.
- Waves progress without bugs.
- Victory and defeat conditions function correctly.
- Camera controls and user interactions behave as expected.

Fix any runtime errors or gameplay-breaking issues.

## Final Deliverable

Deliver a complete, playable 3D tower defense game with a compelling cyberpunk atmosphere.

Provide the full source code, installation instructions, and commands to run the game locally.

**Important: Do not stop after building the environment or a static demonstration. The primary goal is to deliver a genuinely playable, strategically interesting, visually polished game with functioning mechanics.**

Make reasonable design decisions independently and focus on delivering a cohesive experience.
