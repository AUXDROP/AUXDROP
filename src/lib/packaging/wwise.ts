/**
 * Wwise: a project folder (<Pack>.wproj + Work Unit XML) with an Actor-Mixer
 * per pack, a Random Container per variation group (±8% pitch randomizer,
 * avoid-repeat), Sound SFX objects with looping set from the creator's files,
 * Play_/Stop_ events, a pre-allocated SoundBank holding the events, and the
 * Master Audio Bus + Default Conversion Settings work units they reference.
 * The tab-delimited import sheet stays as a second route into an existing project.
 */
import { bracedGuid, join, PITCH_VARIATION_CENTS, shortId, xmlEscape, type LayoutPack, type Placed, type SoundGroup } from "./common";

/** Work unit schema of Wwise 2021.1; newer Wwise versions migrate it on open. */
export const WWISE_SCHEMA_VERSION = 110;

const doc = (type: string, id: string, body: string[]) =>
  ['<?xml version="1.0" encoding="utf-8"?>', `<WwiseDocument Type="${type}" ID="${id}" SchemaVersion="${WWISE_SCHEMA_VERSION}">`, ...body, "</WwiseDocument>", ""].join("\n");

const ind = (n: number, s: string) => "\t".repeat(n) + s;

function wwiseSheet(packFolder: string, placed: Placed[]): string {
  const rows = placed.map((p) =>
    [
      join("Originals", "SFX", packFolder, p.folder, `${p.base}.wav`).replace(/\//g, "\\"),
      `\\Actor-Mixer Hierarchy\\Default Work Unit\\<Actor-Mixer>${packFolder}${p.folder ? `\\<Virtual Folder>${p.folder}` : ""}\\<Sound SFX>${p.base}`,
      p.file.loopable ? "True" : "False",
      p.file.displayName.replace(/[\t\r\n]/g, " "),
    ].join("\t"),
  );
  return ["Audio File\tObject Path\t@IsLoopingEnabled\tNotes", ...rows].join("\r\n") + "\r\n";
}

/** Generated Wwise project files, paths relative to the layout root (WAVs sit in Originals/SFX/<Pack>/). */
export function wwiseFiles(pack: LayoutPack, packFolder: string, placed: Placed[], groups: SoundGroup[]): { path: string; text: string }[] {
  const G = (...parts: string[]) => bracedGuid(true, pack.id, "wwise", ...parts);
  const S = (...parts: string[]) => shortId(pack.id, "wwise", ...parts);
  const ids = {
    project: G("project"),
    amhWu: G("wu", "actor-mixer"),
    eventsWu: G("wu", "events"),
    banksWu: G("wu", "soundbanks"),
    busWu: G("wu", "master-mixer"),
    convWu: G("wu", "conversion"),
    masterBus: G("master-audio-bus"),
    conversion: G("default-conversion"),
    mixer: G("actor-mixer"),
    bank: G("soundbank"),
  };
  const busRef = (n: number) => [
    ind(n, "<ReferenceList>"),
    ind(n + 1, '<Reference Name="Conversion">'),
    ind(n + 2, `<ObjectRef Name="Default Conversion Settings" ID="${ids.conversion}" WorkUnitID="${ids.convWu}"/>`),
    ind(n + 1, "</Reference>"),
    ind(n + 1, '<Reference Name="OutputBus">'),
    ind(n + 2, `<ObjectRef Name="Master Audio Bus" ID="${ids.masterBus}" WorkUnitID="${ids.busWu}"/>`),
    ind(n + 1, "</Reference>"),
    ind(n, "</ReferenceList>"),
  ];

  const objectId = (g: SoundGroup) => G("object", g.name);
  const sound = (p: Placed, loop: boolean, n: number): string[] => {
    const id = G("sound", p.file.id);
    const src = G("source", p.file.id);
    const name = xmlEscape(p.base);
    return [
      ind(n, `<Sound Name="${name}" ID="${id}" ShortID="${S("sound", p.file.id)}">`),
      ind(n + 1, "<PropertyList>"),
      ...(loop ? [ind(n + 2, '<Property Name="IsLoopingEnabled" Type="bool" Value="True"/>')] : []),
      ind(n + 2, `<Property Name="IsStreamingEnabled" Type="bool" Value="${p.file.loopable || p.file.durationSeconds > 10 ? "True" : "False"}"/>`),
      ind(n + 1, "</PropertyList>"),
      ind(n + 1, "<ChildrenList>"),
      ind(n + 2, `<AudioFileSource Name="${name}" ID="${src}">`),
      ind(n + 3, "<Language>SFX</Language>"),
      ind(n + 3, `<AudioFile>${xmlEscape(join(packFolder, p.folder, `${p.base}.wav`).replace(/\//g, "\\"))}</AudioFile>`),
      ind(n + 3, "<MediaIDList>"),
      ind(n + 4, `<MediaID ID="${S("media", p.file.id)}"/>`),
      ind(n + 3, "</MediaIDList>"),
      ind(n + 2, "</AudioFileSource>"),
      ind(n + 1, "</ChildrenList>"),
      ind(n + 1, "<ActiveSourceList>"),
      ind(n + 2, `<ActiveSource Name="${name}" ID="${src}" Platform="Linked"/>`),
      ind(n + 1, "</ActiveSourceList>"),
      ind(n, "</Sound>"),
    ];
  };

  const children: string[] = [];
  for (const g of groups) {
    if (g.items.length === 1) {
      children.push(...sound(g.items[0]!, g.loop, 6));
      continue;
    }
    const name = xmlEscape(g.name);
    children.push(
      ind(6, `<RandomSequenceContainer Name="${name}" ID="${objectId(g)}" ShortID="${S("object", g.name)}">`),
      ind(7, "<PropertyList>"),
      ind(8, '<Property Name="RandomOrSequence" Type="int16" Value="1"/>'),
      ind(8, '<Property Name="RandomAvoidRepeatingCount" Type="int16" Value="1"/>'),
      ind(8, '<Property Name="Pitch" Type="int32">'),
      ind(9, "<ModifierList>"),
      ind(10, "<ModifierInfo>"),
      ind(11, `<Modifier Name="" ID="${G("pitch-randomizer", g.name)}">`),
      ind(12, "<PropertyList>"),
      ind(13, '<Property Name="Enabled" Type="bool" Value="True"/>'),
      ind(13, `<Property Name="Max" Type="Real64" Value="${PITCH_VARIATION_CENTS}"/>`),
      ind(13, `<Property Name="Min" Type="Real64" Value="-${PITCH_VARIATION_CENTS}"/>`),
      ind(12, "</PropertyList>"),
      ind(11, "</Modifier>"),
      ind(10, "</ModifierInfo>"),
      ind(9, "</ModifierList>"),
      ind(8, "</Property>"),
      ind(7, "</PropertyList>"),
      ind(7, "<ChildrenList>"),
      ...g.items.flatMap((p) => sound(p, false, 8)),
      ind(7, "</ChildrenList>"),
      ind(6, "</RandomSequenceContainer>"),
    );
  }
  const targetOf = (g: SoundGroup) => (g.items.length === 1 ? { name: g.items[0]!.base, id: G("sound", g.items[0]!.file.id) } : { name: g.name, id: objectId(g) });

  const amh = doc("WorkUnit", ids.amhWu, [
    ind(1, "<AudioObjects>"),
    ind(2, `<WorkUnit Name="${xmlEscape(packFolder)}" ID="${ids.amhWu}" PersistMode="Standalone">`),
    ind(3, "<ChildrenList>"),
    ind(4, `<ActorMixer Name="${xmlEscape(packFolder)}" ID="${ids.mixer}" ShortID="${S("actor-mixer")}">`),
    ...busRef(5),
    ind(5, "<ChildrenList>"),
    ...children,
    ind(5, "</ChildrenList>"),
    ind(4, "</ActorMixer>"),
    ind(3, "</ChildrenList>"),
    ind(2, "</WorkUnit>"),
    ind(1, "</AudioObjects>"),
  ]);

  const events: { name: string; id: string }[] = [];
  const eventXml: string[] = [];
  for (const g of groups) {
    const t = targetOf(g);
    const actions: [string, number][] = g.loop ? [["Play", 1], ["Stop", 2]] : [["Play", 1]];
    for (const [verb, type] of actions) {
      const name = `${verb}_${g.name}`;
      const id = G("event", name);
      events.push({ name, id });
      eventXml.push(
        ind(4, `<Event Name="${xmlEscape(name)}" ID="${id}">`),
        ind(5, "<ChildrenList>"),
        ind(6, `<Action Name="" ID="${G("action", name)}" ShortID="${S("action", name)}">`),
        ind(7, "<PropertyList>"),
        ind(8, `<Property Name="ActionType" Type="int16" Value="${type}"/>`),
        ind(7, "</PropertyList>"),
        ind(7, "<ReferenceList>"),
        ind(8, '<Reference Name="Target">'),
        ind(9, `<ObjectRef Name="${xmlEscape(t.name)}" ID="${t.id}" WorkUnitID="${ids.amhWu}"/>`),
        ind(8, "</Reference>"),
        ind(7, "</ReferenceList>"),
        ind(6, "</Action>"),
        ind(5, "</ChildrenList>"),
        ind(4, "</Event>"),
      );
    }
  }
  const eventsDoc = doc("WorkUnit", ids.eventsWu, [
    ind(1, "<Events>"),
    ind(2, `<WorkUnit Name="${xmlEscape(packFolder)}" ID="${ids.eventsWu}" PersistMode="Standalone">`),
    ind(3, "<ChildrenList>"),
    ...eventXml,
    ind(3, "</ChildrenList>"),
    ind(2, "</WorkUnit>"),
    ind(1, "</Events>"),
  ]);

  const banksDoc = doc("WorkUnit", ids.banksWu, [
    ind(1, "<SoundBanks>"),
    ind(2, `<WorkUnit Name="${xmlEscape(packFolder)}" ID="${ids.banksWu}" PersistMode="Standalone">`),
    ind(3, "<ChildrenList>"),
    ind(4, `<SoundBank Name="${xmlEscape(packFolder)}" ID="${ids.bank}">`),
    ind(5, "<ObjectInclusionList>"),
    ...events.map((e) => ind(6, `<ObjectRef Name="${xmlEscape(e.name)}" ID="${e.id}" WorkUnitID="${ids.eventsWu}" Filter="7"/>`)),
    ind(5, "</ObjectInclusionList>"),
    ind(4, "</SoundBank>"),
    ind(3, "</ChildrenList>"),
    ind(2, "</WorkUnit>"),
    ind(1, "</SoundBanks>"),
  ]);

  const busDoc = doc("WorkUnit", ids.busWu, [
    ind(1, "<Busses>"),
    ind(2, `<WorkUnit Name="Default Work Unit" ID="${ids.busWu}" PersistMode="Standalone">`),
    ind(3, "<ChildrenList>"),
    ind(4, `<Bus Name="Master Audio Bus" ID="${ids.masterBus}"/>`),
    ind(3, "</ChildrenList>"),
    ind(2, "</WorkUnit>"),
    ind(1, "</Busses>"),
  ]);

  const convDoc = doc("WorkUnit", ids.convWu, [
    ind(1, "<Conversions>"),
    ind(2, `<WorkUnit Name="Default Work Unit" ID="${ids.convWu}" PersistMode="Standalone">`),
    ind(3, "<ChildrenList>"),
    ind(4, `<Conversion Name="Default Conversion Settings" ID="${ids.conversion}"/>`),
    ind(3, "</ChildrenList>"),
    ind(2, "</WorkUnit>"),
    ind(1, "</Conversions>"),
  ]);

  const wproj = doc("Project", ids.project, [
    ind(1, "<ProjectInfo>"),
    ind(2, `<Project Name="${xmlEscape(packFolder)}" Version="1" Type="2" ID="${ids.project}">`),
    ind(3, "<PropertyList>"),
    ind(4, '<Property Name="DefaultLanguage" Type="string" Value="English(US)"/>'),
    ind(4, '<Property Name="SoundBankHeaderFilePath" Type="string" Value="GeneratedSoundBanks"/>'),
    ind(3, "</PropertyList>"),
    ind(3, "<MiscSettings>"),
    ind(4, "<LanguageList>"),
    ind(5, `<Language Name="English(US)" ID="${G("lang", "en-us")}"/>`),
    ind(5, `<Language Name="SFX" ID="${G("lang", "sfx")}"/>`),
    ind(5, `<Language Name="External" ID="${G("lang", "external")}"/>`),
    ind(5, `<Language Name="Mixed" ID="${G("lang", "mixed")}"/>`),
    ind(4, "</LanguageList>"),
    ind(4, "<Platforms>"),
    ind(5, `<Platform Name="Windows" ID="${G("platform", "windows")}" ReferencePlatform="Windows"/>`),
    ind(4, "</Platforms>"),
    ind(3, "</MiscSettings>"),
    ind(2, "</Project>"),
    ind(1, "</ProjectInfo>"),
  ]);

  return [
    { path: `${packFolder}.wproj`, text: wproj },
    { path: `Actor-Mixer Hierarchy/${packFolder}.wwu`, text: amh },
    { path: `Events/${packFolder}.wwu`, text: eventsDoc },
    { path: `SoundBanks/${packFolder}.wwu`, text: banksDoc },
    { path: "Master-Mixer Hierarchy/Default Work Unit.wwu", text: busDoc },
    { path: "Conversion Settings/Default Work Unit.wwu", text: convDoc },
    { path: "AUXDROP_Wwise_Import.tsv", text: wwiseSheet(packFolder, placed) },
  ];
}
