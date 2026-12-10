'use strict';
// Presets touch only their own keys; null puts a key back to the port's default.
window.PRESETS = [
  {
    id: 'stable120',
    name: { de: '120 FPS stabil', en: 'Stable 120 FPS' },
    text: {
      de: 'Kurze Bildwarteschlange, keine Zwischenbilder, mehr Threads zum Vorbereiten. Auf einem 7800X3D mit RTX 4070 Super hält das 120 FPS ohne Einbruch, auch auf den Himmelsinseln.',
      en: 'Short frame queue, no generated frames, more threads for preparing work. On a 7800X3D with an RTX 4070 Super this holds 120 FPS without drops, sky islands included.'
    },
    values: { fps_limit: '120', frame_queue: '1', frame_gen: 'off', replay_workers: '4', lib_prebuild_threads: '8', reflex: 'boost' }
  },
  {
    id: 'calm60',
    name: { de: 'Ruhige 60', en: 'Calm 60' },
    text: {
      de: 'Halbe Last für Prozessor und Grafikkarte. Leiser und kühler, gut für lange Abende.',
      en: 'Half the load on CPU and GPU. Quieter and cooler, good for long evenings.'
    },
    values: { fps_limit: '60', frame_queue: '0', frame_gen: 'off', replay_workers: '4', reflex: 'on' }
  },
  {
    id: 'sharp',
    name: { de: 'Schärferes Bild', en: 'Sharper image' },
    text: {
      de: 'Volle Auflösung mit DLAA, feinere Schatten und Gras weiter in die Ferne. Braucht eine RTX-Karte und kostet GPU-Zeit, prüfe die Bildrate mit F10.',
      en: 'Full resolution with DLAA, finer shadows and grass further out. Needs an RTX card and costs GPU time; check the frame rate with F10.'
    },
    values: { render_scale: '100', scene_upscaler: 'dlss', dlss: 'dlaa', shadow_res: '2048', aniso: '16', grass_range: '200' }
  },
  {
    id: 'display',
    name: { de: 'Monitor-Takt', en: 'Monitor rate' },
    text: {
      de: 'Die Bildrate folgt deinem Monitor, höchstens 240. Über 120 FPS nennt der Port das experimentell.',
      en: 'The frame rate follows your monitor, at most 240. The port calls anything above 120 FPS experimental.'
    },
    values: { fps_limit: 'display', frame_queue: '1', frame_gen: 'off', replay_workers: '4' }
  },
  {
    id: 'defaults',
    name: { de: 'Werte des Ports', en: 'Port defaults' },
    text: {
      de: 'Setzt alles, was die Presets ändern, auf die Standardwerte des Ports zurück. Steuerung, Sprache und Ton bleiben.',
      en: 'Puts everything the presets change back to the port\'s defaults. Controls, language and sound stay as they are.'
    },
    values: {
      fps_limit: null, frame_queue: null, frame_gen: null, replay_workers: null, lib_prebuild_threads: null, reflex: null,
      render_scale: null, scene_upscaler: null, dlss: null, shadow_res: null, aniso: null, grass_range: null
    }
  }
];
