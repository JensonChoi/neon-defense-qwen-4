import { useEffect, useRef, useState, useCallback } from 'react';
import { Game } from './game/game';
import type { HudState, Settings, TowerTypeId } from './game/types';
import { TOWERS } from './game/config';
import { TOWER_ORDER } from './game/types';
import './ui/ui.css';

const initialHud: HudState = {
  phase: 'menu', paused: false, speed: 1, credits: 0, reactorHp: 20, reactorMaxHp: 20,
  wave: 0, totalWaves: 20, enemiesLeft: 0, countdown: 0, selection: null, buildType: null,
  kills: 0, combo: 0,
  settings: { sound: true, music: true, bloom: true, shake: true },
  best: { wave: 0, victory: false },
};

interface Toast { id: number; msg: string; kind: 'info' | 'warn' | 'good' | 'bad'; }

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState>(initialHud);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const toastId = useRef(0);

  const addToast = useCallback((msg: string, kind: Toast['kind']) => {
    const id = ++toastId.current;
    setToasts(t => [...t.slice(-3), { id, msg, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3600);
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    const game = new Game(containerRef.current, { onHud: setHud, onToast: addToast });
    gameRef.current = game;
    (window as any).__neonGame = game; // debug/test hook
    return () => { game.dispose(); gameRef.current = null; };
  }, [addToast]);

  const g = () => gameRef.current!;
  const inGame = hud.phase === 'prep' || hud.phase === 'wave';

  return (
    <div className="nd-root">
      <div ref={containerRef} className="nd-canvas-holder" />

      {/* ---------------- top bar ---------------- */}
      {inGame && (
        <div className="nd-topbar">
          <div className="nd-top-left">
            <div className="nd-credits" title="Credits">¤ {hud.credits}</div>
            <div className="nd-reactor" title="Reactor integrity">
              <span className="nd-label">REACTOR</span>
              <div className="nd-hpbar">
                <div
                  className="nd-hpfill"
                  style={{
                    width: `${(hud.reactorHp / hud.reactorMaxHp) * 100}%`,
                    background: hud.reactorHp / hud.reactorMaxHp > 0.5 ? '#22d3ee'
                      : hud.reactorHp / hud.reactorMaxHp > 0.25 ? '#fbbf24' : '#f87171',
                  }}
                />
              </div>
              <span className="nd-hpnum">{hud.reactorHp}/{hud.reactorMaxHp}</span>
            </div>
          </div>

          <div className="nd-top-center">
            <div className="nd-wave">WAVE {hud.wave}<span className="nd-dim">/{hud.totalWaves}</span></div>
            {hud.phase === 'wave' && (
              <div className="nd-enemies">HOSTILES: {hud.enemiesLeft}</div>
            )}
            {hud.phase === 'prep' && (
              <button className="nd-btn nd-btn-primary nd-startwave" onClick={() => g().startWaveNow()}>
                ▶ START WAVE {hud.wave + 1} <span className="nd-dim">({hud.countdown}s)</span>
              </button>
            )}
          </div>

          <div className="nd-top-right">
            {hud.combo >= 3 && <div className="nd-combo">COMBO ×{hud.combo}</div>}
            <div className="nd-speed">
              {[1, 2, 3].map(s => (
                <button key={s}
                  className={`nd-btn nd-speedbtn ${hud.speed === s ? 'active' : ''}`}
                  onClick={() => g().setSpeed(s)}>{s}×</button>
              ))}
            </div>
            <button className="nd-btn" onClick={() => g().togglePause()}>{hud.paused ? '▶' : '❚❚'}</button>
            <button className="nd-btn" onClick={() => setShowSettings(true)}>⚙</button>
          </div>
        </div>
      )}

      {/* ---------------- build panel ---------------- */}
      {inGame && hud.selection?.kind === 'slot' && (
        <BuildPanel hud={hud} onHover={t => g().setHoverBuild(t)} onPick={t => g().confirmBuild(t)} />
      )}

      {/* ---------------- tower panel ---------------- */}
      {inGame && hud.selection?.kind === 'tower' && hud.selection.tower && (
        <TowerPanel
          info={hud.selection.tower}
          credits={hud.credits}
          onUpgrade={() => g().upgradeSelected()}
          onSell={() => g().sellSelected()}
          onClose={() => g().cancelSelection()}
        />
      )}

      {/* ---------------- toasts ---------------- */}
      <div className="nd-toasts">
        {toasts.map(t => <div key={t.id} className={`nd-toast nd-toast-${t.kind}`}>{t.msg}</div>)}
      </div>

      {/* ---------------- screens ---------------- */}
      {hud.phase === 'menu' && (
        <MainMenu
          best={hud.best}
          onPlay={() => g().newGame()}
          onSettings={() => setShowSettings(true)}
        />
      )}
      {hud.paused && inGame && (
        <PauseScreen
          onResume={() => g().togglePause()}
          onSettings={() => setShowSettings(true)}
          onMenu={() => g().toMenu()}
        />
      )}
      {(hud.phase === 'victory' || hud.phase === 'defeat') && (
        <EndScreen
          victory={hud.phase === 'victory'}
          hud={hud}
          onReplay={() => g().newGame()}
          onMenu={() => g().toMenu()}
        />
      )}
      {showSettings && (
        <SettingsModal
          settings={hud.settings}
          onChange={s => g().applySettings(s)}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function BuildPanel({ hud, onHover, onPick }: {
  hud: HudState;
  onHover: (t: TowerTypeId | null) => void;
  onPick: (t: TowerTypeId) => void;
}) {
  return (
    <div className="nd-buildpanel">
      <div className="nd-panel-title">CONSTRUCT — select tower</div>
      <div className="nd-buildrow">
        {TOWER_ORDER.map((t, i) => {
          const def = TOWERS[t];
          const cost = def.levels[0].cost;
          const afford = hud.credits >= cost;
          return (
            <button
              key={t}
              className={`nd-buildcard ${afford ? '' : 'nd-disabled'} ${hud.buildType === t ? 'nd-hovered' : ''}`}
              style={{ borderColor: afford ? def.cssColor : undefined }}
              onMouseEnter={() => onHover(t)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onPick(t)}
            >
              <div className="nd-buildcard-head">
                <span className="nd-buildkey">{i + 1}</span>
                <span className="nd-buildname" style={{ color: def.cssColor }}>{def.name}</span>
              </div>
              <div className="nd-buildcost">¤ {cost}</div>
              <div className="nd-buildstats">
                DMG {def.levels[0].damage} · {def.levels[0].rate}/s · RNG {def.levels[0].range}
              </div>
              <div className="nd-builddesc">{def.desc}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TowerPanel({ info, credits, onUpgrade, onSell, onClose }: {
  info: NonNullable<Extract<HudState['selection'], { kind: 'tower' }>['tower']>;
  credits: number;
  onUpgrade: () => void;
  onSell: () => void;
  onClose: () => void;
}) {
  const def = TOWERS[info.type];
  return (
    <div className="nd-towerpanel" style={{ borderColor: def.cssColor }}>
      <div className="nd-panel-title" style={{ color: def.cssColor }}>
        {def.name} <span className="nd-lvl">LV {info.level + 1}</span>
      </div>
      <div className="nd-tstats">
        <div><span>DMG</span>{info.damage}</div>
        <div><span>RATE</span>{info.rate}/s</div>
        <div><span>RANGE</span>{info.range}</div>
        <div><span>KILLS</span>{info.kills}</div>
      </div>
      {info.special && <div className="nd-special">★ {info.special}</div>}
      <div className="nd-tactions">
        {info.upgradeCost !== null ? (
          <button
            className={`nd-btn nd-btn-primary ${credits >= info.upgradeCost ? '' : 'nd-disabled'}`}
            onClick={onUpgrade}
          >
            ⬆ UPGRADE ¤{info.upgradeCost}
          </button>
        ) : (
          <div className="nd-maxlvl">MAX LEVEL</div>
        )}
        <button className="nd-btn nd-btn-danger" onClick={onSell}>✕ SELL ¤{info.sellValue}</button>
      </div>
      <button className="nd-close" onClick={onClose}>✕</button>
    </div>
  );
}

// ---------------------------------------------------------------------------

function MainMenu({ best, onPlay, onSettings }: {
  best: HudState['best']; onPlay: () => void; onSettings: () => void;
}) {
  return (
    <div className="nd-screen">
      <div className="nd-menu">
        <div className="nd-title-glitch" data-text="NEON DEFENSE">NEON DEFENSE</div>
        <div className="nd-subtitle">CYBERPUNK TOWER DEFENSE</div>
        <div className="nd-menu-buttons">
          <button className="nd-btn nd-btn-primary nd-btn-big" onClick={onPlay}>▶ INITIATE DEFENSE</button>
          <button className="nd-btn nd-btn-big" onClick={onSettings}>⚙ SETTINGS</button>
        </div>
        {best.wave > 0 && (
          <div className="nd-best">
            BEST RUN: WAVE {best.wave}{best.victory ? ' · ★ VICTORY' : ''}
          </div>
        )}
        <div className="nd-controls">
          <div><b>LMB</b> select / build &nbsp; <b>RMB</b> cancel / rotate &nbsp; <b>WHEEL</b> zoom</div>
          <div><b>WASD</b> pan &nbsp; <b>1-5</b> quick build &nbsp; <b>U</b> upgrade &nbsp; <b>X</b> sell</div>
          <div><b>SPACE</b> start wave &nbsp; <b>P</b> pause &nbsp; <b>ESC</b> cancel</div>
        </div>
      </div>
    </div>
  );
}

function PauseScreen({ onResume, onSettings, onMenu }: {
  onResume: () => void; onSettings: () => void; onMenu: () => void;
}) {
  return (
    <div className="nd-screen nd-screen-dim">
      <div className="nd-menu">
        <div className="nd-title-small">PAUSED</div>
        <div className="nd-menu-buttons">
          <button className="nd-btn nd-btn-primary nd-btn-big" onClick={onResume}>▶ RESUME</button>
          <button className="nd-btn nd-btn-big" onClick={onSettings}>⚙ SETTINGS</button>
          <button className="nd-btn nd-btn-danger nd-btn-big" onClick={onMenu}>✕ ABANDON RUN</button>
        </div>
      </div>
    </div>
  );
}

function EndScreen({ victory, hud, onReplay, onMenu }: {
  victory: boolean; hud: HudState; onReplay: () => void; onMenu: () => void;
}) {
  return (
    <div className="nd-screen nd-screen-dim">
      <div className="nd-menu">
        <div className={`nd-title-small ${victory ? 'nd-victory' : 'nd-defeat'}`}>
          {victory ? '◆ VICTORY ◆' : '✕ REACTOR LOST ✕'}
        </div>
        <div className="nd-endstats">
          <div><span>WAVES SURVIVED</span>{victory ? hud.totalWaves : Math.max(0, hud.wave - 1)}</div>
          <div><span>TOWERS DESTROYED ENEMIES</span>{hud.kills}</div>
          <div><span>CREDITS</span>¤ {hud.credits}</div>
        </div>
        <div className="nd-menu-buttons">
          <button className="nd-btn nd-btn-primary nd-btn-big" onClick={onReplay}>↻ DEFEND AGAIN</button>
          <button className="nd-btn nd-btn-big" onClick={onMenu}>MAIN MENU</button>
        </div>
      </div>
    </div>
  );
}

function SettingsModal({ settings, onChange, onClose }: {
  settings: Settings; onChange: (s: Settings) => void; onClose: () => void;
}) {
  const toggle = (k: keyof Settings) => onChange({ ...settings, [k]: !settings[k] });
  return (
    <div className="nd-screen nd-screen-dim" onClick={onClose}>
      <div className="nd-menu nd-settings" onClick={e => e.stopPropagation()}>
        <div className="nd-title-small">SETTINGS</div>
        <div className="nd-settings-list">
          {([
            ['sound', 'SOUND EFFECTS'],
            ['music', 'MUSIC'],
            ['bloom', 'BLOOM (neon glow)'],
            ['shake', 'CAMERA SHAKE'],
          ] as [keyof Settings, string][]).map(([k, label]) => (
            <button key={k} className={`nd-toggle ${settings[k] ? 'on' : ''}`} onClick={() => toggle(k)}>
              <span>{label}</span>
              <span className="nd-toggle-state">{settings[k] ? 'ON' : 'OFF'}</span>
            </button>
          ))}
        </div>
        <button className="nd-btn nd-btn-primary" onClick={onClose}>CLOSE</button>
      </div>
    </div>
  );
}