/**
 * FMOD Studio: a project folder (<Pack>.fspro + Metadata/ XML in FMOD's
 * object/property/relationship serialization) with one audio file object per
 * WAV, one event per cue (multi instrument with pitch randomization for
 * variation groups, loop regions at the creator's smpl loop points), Intensity
 * and Speed parameter presets, and one bank. Also keeps the scripted import
 * (Scripts/auxdrop_fmod_import.js) as a second route into an existing project.
 */
import { bracedGuid, join, PITCH_VARIATION_CENTS, secs, soundKind, xmlEscape, type LayoutPack, type Placed, type SoundGroup } from "./common";

export const FMOD_SERIALIZATION_MODEL = "Studio.02.02.00";

type Props = Record<string, string | number | boolean>;
interface FmodObject {
  cls: string;
  id: string;
  props?: Props;
  rels?: Record<string, string[]>;
}

const fmt = (v: string | number | boolean) => (typeof v === "boolean" ? (v ? "true" : "false") : typeof v === "number" ? String(Number(v.toFixed(6))) : v);

export function fmodXml(objects: FmodObject[]): string {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', `<objects serializationModel="${FMOD_SERIALIZATION_MODEL}">`];
  for (const o of objects) {
    const props = Object.entries(o.props ?? {});
    const rels = Object.entries(o.rels ?? {}).filter(([, d]) => d.length);
    if (!props.length && !rels.length) {
      out.push(`\t<object class="${o.cls}" id="${o.id}" />`);
      continue;
    }
    out.push(`\t<object class="${o.cls}" id="${o.id}">`);
    for (const [k, v] of props) out.push(`\t\t<property name="${k}">`, `\t\t\t<value>${xmlEscape(fmt(v))}</value>`, "\t\t</property>");
    for (const [k, dests] of rels) {
      out.push(`\t\t<relationship name="${k}">`);
      for (const d of dests) out.push(`\t\t\t<destination>${d}</destination>`);
      out.push("\t\t</relationship>");
    }
    out.push("\t</object>");
  }
  out.push("</objects>", "");
  return out.join("\n");
}

function importScript(packFolder: string, placed: Placed[]): string {
  const rows = placed.map((p) => `    { path: ${JSON.stringify(join(packFolder, p.folder, `${p.base}.wav`))}, name: ${JSON.stringify(p.base)}, loop: ${p.file.loopable}, length: ${Number(p.file.durationSeconds.toFixed(3))} },`);
  return `// AUXDROP: FMOD Studio script, a second route into an existing project.
// Put this file in your project's Scripts folder, copy Assets/ next to the
// .fspro file, then Scripts > Reload and Scripts > AUXDROP > Import.
studio.menu.addMenuItem({
  name: "AUXDROP\\\\Import ${packFolder.replace(/"/g, "")}",
  execute: function () {
    var root = studio.project.filePath.replace(/[^\\\\/]*$/, "") + "Assets/";
    var files = [
${rows.join("\n")}
    ];
    var folder = studio.project.create("EventFolder");
    folder.name = ${JSON.stringify(packFolder)};
    folder.folder = studio.project.workspace.masterEventFolder;
    files.forEach(function (f) {
      var asset = studio.project.importAudioFile(root + f.path);
      if (!asset) { console.log("AUXDROP: could not import " + f.path); return; }
      var event = studio.project.create("Event");
      event.name = f.name;
      event.folder = folder;
      var track = event.addGroupTrack();
      var sound = track.addSound(event.timeline, "SingleSound", 0, f.length);
      sound.audioFile = asset;
      if (f.loop) { sound.looping = true; }
    });
    console.log("AUXDROP: imported " + files.length + " sounds.");
  }
});
`;
}

/** Generated FMOD project files, paths relative to the layout root (WAVs sit in Assets/<Pack>/). */
export function fmodFiles(pack: LayoutPack, packFolder: string, placed: Placed[], groups: SoundGroup[]): { path: string; text: string }[] {
  const g = (...parts: string[]) => bracedGuid(false, pack.id, "fmod", ...parts);
  const ids = {
    project: g("project"),
    workspace: g("workspace"),
    masterEventFolder: g("masterEventFolder"),
    masterAssetFolder: g("masterAssetFolder"),
    masterBankFolder: g("masterBankFolder"),
    masterParameterPresetFolder: g("masterParameterPresetFolder"),
    mixer: g("mixer"),
    masterBus: g("masterBus"),
    masterBusFx: g("masterBusFx"),
    masterBusFader: g("masterBusFader"),
    masterBusPanner: g("masterBusPanner"),
    eventFolder: g("eventFolder"),
    bank: g("bank"),
  };
  const files: { path: string; text: string }[] = [];
  const meta = (path: string, objects: FmodObject[]) => files.push({ path: join("Metadata", path), text: fmodXml(objects) });

  files.push({ path: `${packFolder}.fspro`, text: fmodXml([{ cls: "Project", id: ids.project, props: { name: packFolder }, rels: { workspace: [ids.workspace] } }]) });

  meta("Workspace.xml", [
    {
      cls: "Workspace",
      id: ids.workspace,
      rels: {
        masterEventFolder: [ids.masterEventFolder],
        masterAssetFolder: [ids.masterAssetFolder],
        masterBankFolder: [ids.masterBankFolder],
        masterParameterPresetFolder: [ids.masterParameterPresetFolder],
        mixer: [ids.mixer],
      },
    },
    { cls: "MasterEventFolder", id: ids.masterEventFolder, props: { name: "Master" } },
    { cls: "MasterAssetFolder", id: ids.masterAssetFolder },
    { cls: "MasterBankFolder", id: ids.masterBankFolder, props: { name: "Master" } },
    { cls: "MasterParameterPresetFolder", id: ids.masterParameterPresetFolder },
  ]);

  meta("Mixer.xml", [
    { cls: "Mixer", id: ids.mixer, rels: { masterBus: [ids.masterBus] } },
    { cls: "MixerMaster", id: ids.masterBus, props: { name: "Master Bus" }, rels: { effectChain: [ids.masterBusFx], panner: [ids.masterBusPanner] } },
    { cls: "MixerBusEffectChain", id: ids.masterBusFx, rels: { effects: [ids.masterBusFader] } },
    { cls: "MixerBusFader", id: ids.masterBusFader },
    { cls: "MixerBusPanner", id: ids.masterBusPanner },
  ]);

  meta(`Bank/${ids.bank}.xml`, [{ cls: "Bank", id: ids.bank, props: { name: packFolder }, rels: { folder: [ids.masterBankFolder] } }]);
  meta(`EventFolder/${ids.eventFolder}.xml`, [{ cls: "EventFolder", id: ids.eventFolder, props: { name: packFolder }, rels: { folder: [ids.masterEventFolder] } }]);

  // Parameter sheets: Intensity and Speed presets (0..1) that loop and music events expose.
  const presets = ["Intensity", "Speed"].map((name) => ({ name, id: g("preset", name), param: g("preset", name, "parameter") }));
  for (const p of presets) {
    meta(`ParameterPreset/${p.id}.xml`, [
      { cls: "ParameterPreset", id: p.id, props: { name: p.name }, rels: { folder: [ids.masterParameterPresetFolder], parameter: [p.param] } },
      { cls: "GameParameter", id: p.param, props: { parameterType: 0, minimum: 0, maximum: 1, initialValue: p.name === "Intensity" ? 0.5 : 0 } },
    ]);
  }

  const assetId = (p: Placed) => g("asset", p.file.id);
  for (const p of placed) {
    meta(`Asset/${assetId(p)}.xml`, [
      {
        cls: "AudioFile",
        id: assetId(p),
        props: {
          assetPath: join(packFolder, p.folder, `${p.base}.wav`),
          isStreaming: p.file.loopable || p.file.durationSeconds > 10,
          frequencyInKHz: p.file.sampleRateHz / 1000,
          channelCount: p.file.channels,
          length: p.file.durationSeconds,
        },
        rels: { masterAssetFolder: [ids.masterAssetFolder] },
      },
    ]);
  }

  for (const grp of groups) {
    const e = (...parts: string[]) => g("event", grp.name, ...parts);
    const first = grp.items[0]!.file;
    const length = Math.max(...grp.items.map((p) => p.file.durationSeconds));
    const kind = soundKind(grp);
    const withParams = grp.loop || kind === "music";
    const objs: FmodObject[] = [];
    const instrument = e("instrument");
    const loopRegion = e("loopRegion");
    const proxies = withParams ? presets.map((p) => ({ id: e("proxy", p.name), preset: p.id })) : [];
    const modulator = e("pitchRandomizer");

    objs.push({
      cls: "Event",
      id: e(),
      props: { name: grp.name, note: `AUXDROP ${kind}${grp.items.length > 1 ? `, ${grp.items.length} variations` : ""}${grp.loop ? ", loop" : ""}` },
      rels: {
        folder: [ids.eventFolder],
        mixer: [e("mixer")],
        masterTrack: [e("masterTrack")],
        mixerInput: [e("mixerInput")],
        automatableProperties: [e("automatable")],
        markerTracks: [e("markerTrack")],
        groupTracks: [e("groupTrack")],
        timeline: [e("timeline")],
        banks: [ids.bank],
        parameters: proxies.map((p) => p.id),
      },
    });
    objs.push({ cls: "EventMixer", id: e("mixer"), rels: { masterBus: [e("mixerMaster")] } });
    objs.push({ cls: "EventMixerMaster", id: e("mixerMaster"), rels: { effectChain: [e("mixerMasterFx")], panner: [e("mixerMasterPanner")] } });
    objs.push({ cls: "MixerBusEffectChain", id: e("mixerMasterFx"), rels: { effects: [e("mixerMasterFader")] } });
    objs.push({ cls: "MixerBusFader", id: e("mixerMasterFader") });
    objs.push({ cls: "MixerBusPanner", id: e("mixerMasterPanner") });
    objs.push({ cls: "MasterTrack", id: e("masterTrack"), rels: { mixerGroup: [e("mixerMaster")] } });
    objs.push({ cls: "MixerInput", id: e("mixerInput"), rels: { output: [ids.masterBus] } });
    objs.push({ cls: "EventAutomatableProperties", id: e("automatable"), props: { isPersistent: grp.loop } });
    objs.push({ cls: "MarkerTrack", id: e("markerTrack") });
    objs.push({ cls: "GroupTrack", id: e("groupTrack"), rels: { modules: [instrument], mixerGroup: [e("mixerGroup")] } });
    objs.push({ cls: "EventMixerGroup", id: e("mixerGroup"), props: { name: "Audio 1" }, rels: { effectChain: [e("mixerGroupFx")], panner: [e("mixerGroupPanner")], output: [e("mixerMaster")] } });
    objs.push({ cls: "MixerBusEffectChain", id: e("mixerGroupFx"), rels: { effects: [e("mixerGroupFader")] } });
    objs.push({ cls: "MixerBusFader", id: e("mixerGroupFader") });
    objs.push({ cls: "MixerBusPanner", id: e("mixerGroupPanner") });
    objs.push({ cls: "Timeline", id: e("timeline"), rels: { modules: [instrument], markers: grp.loop ? [loopRegion] : [] } });

    if (grp.items.length > 1) {
      const children = grp.items.map((p) => ({ id: e("sound", p.file.id), p }));
      objs.push({ cls: "MultiSound", id: instrument, props: { length, playlistMode: 1 }, rels: { modulators: [modulator], sounds: children.map((c) => c.id) } });
      for (const c of children) objs.push({ cls: "SingleSound", id: c.id, rels: { audioFile: [assetId(c.p)] } });
      objs.push({ cls: "RandomizerModulator", id: modulator, props: { nameOfPropertyBeingModulated: "pitch", amount: Number((PITCH_VARIATION_CENTS / 100).toFixed(2)) } });
    } else {
      objs.push({ cls: "SingleSound", id: instrument, props: { length, looping: grp.loop }, rels: { audioFile: [assetId(grp.items[0]!)] } });
    }
    if (grp.loop) {
      const start = secs(first, first.loopStartSample ?? 0) ?? 0;
      const end = secs(first, first.loopEndSample) ?? first.durationSeconds;
      objs.push({ cls: "LoopRegion", id: loopRegion, props: { position: start, length: Math.max(0, end - start) }, rels: { timeline: [e("timeline")] } });
    }
    for (const p of proxies) objs.push({ cls: "ParameterProxy", id: p.id, rels: { preset: [p.preset] } });
    meta(`Event/${e()}.xml`, objs);
  }

  files.push({ path: "Scripts/auxdrop_fmod_import.js", text: importScript(packFolder, placed) });
  return files;
}
