import { describe, expect, it } from "vitest";
import { toStrictJsonSchema } from "../runner/run-structured.ts";
import { analysisSchema, assemble, buildAnalysisRequest, buildSlotRequest, parts, type Analysis, type Input } from "./reverse.ts";

const input: Input = { image: { label: "@image_1", image: { path: "/ref.png", mimeType: "image/png" }, name: "ref.png" } };

// Golden set 1: the crosswalk photo whose original prompt is printed on the image.
const crosswalk: Analysis = {
  kind: "photo",
  format: "vertical 2:3",
  medium: "cinematic urban fashion photograph",
  anchors: [
    "the subject stands completely still and sharp while the crowd around them streaks with strong motion blur",
    "dead-center symmetrical framing down a long street",
    "muted earthy palette",
  ],
  style: {
    composition: "subject centered in the middle of a busy crosswalk, tall city buildings framing the street symmetrically",
    camera: "eye level, full-body framing, medium lens, subject in sharp focus",
    lighting: "overcast daylight, soft and diffused",
    color: "muted, earthy tones, natural skin tones",
    texture: "accurate motion blur on moving people, crisp fabric texture",
    mood: "calm stillness against rush",
  },
  subject: { description: "a young adult man with short swept light-brown hair", appearances: [{location:"", pose: "standing with hands in pockets, facing the camera", expression: "calm, neutral expression" }] },
  outfit: ["an oversized olive-green jacket", "a white shirt", "loose cargo pants", "white sneakers"].map(description=>({description,locations:[]})),
  scene: "a busy city crosswalk with a crowd of pedestrians rushing past",
  text: [
    { content: "PROMPT", role: "headline", placement: "top center", typography: "wide white sans-serif" },
    { content: "t.me/agency_27", role: "watermark", placement: "top right", typography: "small white" },
  ],
  elements: [],
  layout: "",
  avoid: ["added text, logos or elements"],
  direction: "",
  warnings: [],
  refusal: null,
};

const poster: Analysis = {
  ...crosswalk,
  kind: "poster",
  medium: "black-and-white event poster",
  text: [
    { content: "MARIA", role: "headline", placement: "top, behind the subject", typography: "condensed black capitals" },
    { content: "DRUM & BASS / DUBSTEP", role: "body", placement: "lower center", typography: "bold sans-serif" },
    { content: "NIKE", role: "brand", placement: "on the sneakers", typography: "white" },
    { content: "SATURDAY 01", role: "headline", placement: "lower left", typography: "heavy numerals" },
  ],
  elements: [{kind:"graphic",description:"floating newspaper clippings around the subject",locations:[]}],
  layout: "giant title behind the seated subject, information grid along the bottom",
  avoid: [],
};

describe("reverse", () => {
  it("provides strict JSON schemas for full and per-slot analyses", () => {
    expect(() => toStrictJsonSchema(buildAnalysisRequest(input).schema)).not.toThrow();
    expect(() => toStrictJsonSchema(buildSlotRequest("style", input, crosswalk).schema)).not.toThrow();
    expect(analysisSchema.safeParse({ ...crosswalk, extra: 1 }).success).toBe(false);
  });

  it("sends the one reference image and the user's direction", () => {
    const request = buildAnalysisRequest({ ...input, notes: "subjek wanita berhijab merah" });
    expect(request.images).toEqual([input.image.image]);
    expect(request.prompt).toContain("subjek wanita berhijab merah");
    expect(request.system).toContain("Indonesian");
  });

  it("rebuilds the crosswalk replica from the printed prompt's ingredients", () => {
    const [replica] = assemble(crosswalk, input).prompts;
    expect(replica).toBe(
      "Create a vertical 2:3 cinematic urban fashion photograph. " +
      "Key features: the subject stands completely still and sharp while the crowd around them streaks with strong motion blur; dead-center symmetrical framing down a long street; muted earthy palette. " +
      "Subject: a young adult man with short swept light-brown hair, standing with hands in pockets, facing the camera, calm, neutral expression. " +
      "Wearing an oversized olive-green jacket, a white shirt, loose cargo pants, and white sneakers. " +
      "Setting: a busy city crosswalk with a crowd of pedestrians rushing past. " +
      "Composition: subject centered in the middle of a busy crosswalk, tall city buildings framing the street symmetrically. " +
      "Camera: eye level, full-body framing, medium lens, subject in sharp focus. " +
      "Lighting: overcast daylight, soft and diffused. " +
      "Color: muted, earthy tones, natural skin tones. " +
      "Texture: accurate motion blur on moving people, crisp fabric texture. " +
      "Mood: calm stillness against rush. " +
      'Render the text "PROMPT" in wide white sans-serif, top center. ' +
      "Avoid: added text, logos or elements.",
    );
  });

  it("drops watermarks and says so", () => {
    const result = assemble(crosswalk, input);
    expect(result.prompts.join(" ")).not.toContain("agency_27");
    expect(result.warnings).toContain("Watermark dan handle dibuang dari prompt: t.me/agency_27.");
    expect(result.attachmentGuide).toHaveLength(2);
    expect(assemble(crosswalk, { ...input, replace: [], savedCharacter: { identity: "an adult" } }).attachmentGuide).toHaveLength(1);
  });

  it("keeps the style and swaps subject, outfit and text by default in the template", () => {
    const [, template] = assemble(crosswalk, input).prompts;
    expect(template).toContain("Subject: [SUBJECT], standing with hands in pockets");
    expect(template).toContain("Wearing [OUTFIT 1].");
    expect(template).toContain("Setting: a busy city crosswalk");
    expect(template).toContain('Render the text "[HEADLINE]"');
    expect(template).toContain("Texture: accurate motion blur on moving people");
    expect(template).not.toContain("olive-green");
    expect(template).not.toContain("light-brown hair");
  });

  it("fills the template subject from a saved character and swaps the scene on request", () => {
    const [, template] = assemble(crosswalk, { ...input, savedCharacter: { identity: "an adult woman with warm tan skin" }, replace: ["scene"] }).prompts;
    expect(template).toContain("Subject: an adult woman with warm tan skin, standing with hands in pockets");
    expect(template).toContain("Setting: [SCENE].");
    expect(template).toContain("Wearing an oversized olive-green jacket");
    expect(template).toContain('Render the text "PROMPT"');
  });

  it("numbers repeated text placeholders and hides brands unless they are the user's own", () => {
    const result = assemble(poster, input);
    const [replica, template] = result.prompts;
    expect(replica).toContain('Render the text "MARIA" in condensed black capitals, top, behind the subject.');
    expect(replica).toContain('Render the text "[BRAND]"');
    expect(replica).not.toContain("NIKE");
    expect(template).toContain('"[HEADLINE]"');
    expect(template).toContain('"[BODY TEXT]"');
    expect(template).toContain('"[HEADLINE 2]"');
    expect(template).toContain("Layout: giant title behind the seated subject");
    expect(template).toContain("Graphic elements: floating newspaper clippings around the subject.");
    expect(result.warnings?.some((w) => w.startsWith("Merek diganti [BRAND]: NIKE."))).toBe(true);

    const own = assemble(poster, { ...input, ownBrand: true });
    expect(own.prompts[0]).toContain('"NIKE"');
    expect(own.prompts[1]).toContain('"NIKE"');
    expect(own.warnings?.some((w) => w.startsWith("Merek"))).toBe(false);
  });

  it("fits sentence-cased fragments mid-sentence but keeps transcribed text exact", () => {
    const shouty: Analysis = {
      ...poster,
      subject: { description: "Young adult man", appearances: [{location:"",pose: "Standing upright", expression: "Calm gaze" }] },
      outfit: ["Oversized olive jacket", "White sneakers"].map(description=>({description,locations:[]})),
      text: [{ content: "Hello World.", role: "headline", placement: "Centered", typography: "Bold serif" }],
    };
    const [replica] = assemble(shouty, input).prompts;
    expect(replica).toContain("Subject: young adult man, standing upright, calm gaze.");
    expect(replica).toContain("Wearing oversized olive jacket and white sneakers.");
    expect(replica).toContain('Render the text "Hello World." in bold serif, centered.');
  });

  it("trims overlong fragments by clause and says so, but never the transcribed text", () => {
    const long = "a".repeat(1) + " word".repeat(20);
    const wordy: Analysis = {
      ...poster,
      style: { ...poster.style, mood: "calm, still, contemplative, cinematic, quietly confident, urban, moody, cool, grey, quiet, slow, hushed, distant" },
      text: [{ content: long, role: "body", placement: "bottom", typography: "small" }],
    };
    const result = assemble(wordy, input);
    expect(result.prompts[0]).toContain("Mood: calm, still, contemplative, cinematic, quietly confident, urban, moody, cool, grey.");
    expect(result.prompts[0]).toContain(`"${long}"`);
    expect(result.warnings).toContain("Beberapa deskripsi melebihi anggaran kata dan dipangkas; detail sekunder dibuang.");
    expect(assemble(crosswalk, input).warnings?.some((w) => w.includes("dipangkas"))).toBe(false);
  });

  it("caps long lists the model returns", () => {
    const busy: Analysis = { ...poster, elements: Array.from({ length: 40 }, (_, i) => ({kind:"graphic" as const,description:`shape ${i + 1}`,locations:[]})), avoid: Array.from({ length: 8 }, (_, i) => `risk ${i + 1}`) };
    const [replica] = assemble(busy, input).prompts;
    expect(replica).toContain("and shape 40.");
    expect(replica).not.toContain("shape 41");
    expect(replica).not.toContain("risk 5");
  });

  it("adds the user's direction to the template only", () => {
    const [replica, template] = assemble({ ...crosswalk, direction: "make the subject wear a red hijab" }, { ...input, notes: "pakai hijab merah" }).prompts;
    expect(template).toContain("Direction: make the subject wear a red hijab.");
    expect(replica).not.toContain("Direction");
  });

  it("does not double the period when a description ends with one", () => {
    const analysis = { ...crosswalk, subject: { ...crosswalk.subject!, description: "a young adult with rosy cheeks." } };
    const instruction = assemble(analysis, { ...input, parts: { subject: { mode: "custom", text: "a young adult with rosy cheeks." } } }).prompts[2]!;
    expect(instruction).toContain("Replace the subject with a young adult with rosy cheeks.");
  });

  it("ignores a direction the model wrote without template notes, such as one copied from agent notes", () => {
    const analysis = { ...crosswalk, direction: "focus on analyzing the visual style" };
    const result = assemble(analysis, { ...input, agentNotes: "fokus analisa gaya gambarnya" });
    expect(result.prompts[1]).not.toContain("Direction");
    expect(parts(analysis, input).find((p) => p.id === "direction")?.original).toBe("");
    const request = buildAnalysisRequest({ ...input, agentNotes: "fokus analisa gaya gambarnya" });
    expect(request.prompt).toContain("direction must be an empty string");
    expect(request.prompt).toContain("never copy them into direction");
  });

  it("explains storyboards and character sheets in Indonesian instead of prompting them", () => {
    expect(assemble({ ...crosswalk, kind: "storyboard" }, input).refusal).toMatch(/storyboard/);
    expect(assemble({ ...crosswalk, kind: "character-sheet" }, input).refusal).toMatch(/menu Karakter/);
    expect(assemble({ ...crosswalk, refusal: "Subjek tampak di bawah umur." }, input)).toEqual({ prompts: [], attachments: [], refusal: "Subjek tampak di bawah umur." });
  });

  it("rejects a wrong label or unknown replaceable content", () => {
    expect(() => assemble(crosswalk, { ...input, image: { ...input.image, label: "@image_2" } })).toThrow();
    expect(() => assemble(crosswalk, { ...input, replace: ["pose" as never] })).toThrow();
  });
});

describe("reverse parts v2",()=>{
  it("handles a collage with multiple appearances and a shared flat-lay outfit",()=>{
    const a:Analysis={...crosswalk,kind:"collage",subject:{description:"an adult",appearances:[{location:"center",pose:"standing",expression:"smiling"},{location:"left panel",pose:"sitting",expression:"calm"},{location:"right panel",pose:"walking",expression:""}]},outfit:[{description:"blue jeans",locations:["worn by the subject","flat-lay lower right"]}],elements:[{kind:"panel",description:"night city",locations:["left"]}]};
    const result=assemble(a,{...input,parts:{"outfit:0":{mode:"custom",text:"red trousers"},"pose:1":{mode:"placeholder"}}});
    expect(result.prompts[1]).toContain("Shown 3 times:"); expect(result.prompts[1]).toContain("red trousers, also shown as flat-lay lower right"); expect(result.prompts[1]).toContain("[POSE 2]"); expect(result.prompts[2]).toContain("subject's outfit");
    for(const c of result.changes!) expect(result.prompts[c.panel]!.slice(c.start,c.end)).toBeTruthy();
  });
  it.each([['cityscape',[{kind:'figure' as const,description:'tiny silhouettes',locations:['street']}]],['empty alley',[]],['POV coffee',[{kind:'figure' as const,description:'hand holding coffee',locations:['foreground']}]]])('omits a subject for %s',(_name,elements)=>{
    const result=assemble({...crosswalk,subject:null,outfit:[],elements},input); expect(result.prompts.join(' ')).not.toContain('[SUBJECT]'); expect(result.prompts.join(' ')).not.toContain('Subject:');
  });
  it('validates allowed modes, custom text, watermark, and brand defaults',async()=>{
    const {parts,validateParts}=await import('./reverse.ts'); const a={...poster,elements:[{kind:'figure' as const,description:'hand',locations:[]}]}; const all=parts(a,input);
    expect(all.find(p=>p.id==='element:0')?.modes).not.toContain('placeholder'); expect(all.some(p=>p.original.includes('agency_27'))).toBe(false);
    expect(()=>validateParts(a,input,{'element:0':{mode:'placeholder'}})).toThrow(/Mode/); expect(()=>validateParts(a,input,{'outfit:0':{mode:'custom',text:' '}})).toThrow(/wajib/); expect(()=>validateParts(a,input,{'pose:99':{mode:'keep'}})).toThrow(/dikenal/);
    expect(()=>validateParts(a,input,{'element:0':{mode:'placeholder'}},'en')).toThrow('This mode is not allowed for part element:0.'); expect(()=>validateParts(a,input,{'outfit:0':{mode:'custom',text:' '}},'en')).toThrow('Enter text for part outfit:0.'); expect(()=>validateParts(a,input,{'pose:99':{mode:'keep'}},'en')).toThrow('Unknown part: pose:99.');
    expect(parts(a,{...input,ownBrand:true}).find(p=>p.id==='text:2')?.defaultMode).toBe('keep');
  });
  it('builds edit instructions and retains changed elements during summarization',()=>{
    const elements=Array.from({length:40},(_,i)=>({kind:'panel' as const,description:`panel ${i} with many visual details and objects in view`,locations:[]}));
    const a={...poster,elements}; const result=assemble(a,{...input,parts:{'element:0':{mode:'custom',text:'a red door'},'text:0':{mode:'custom',text:'New title'},scene:{mode:'remove'},direction:{mode:'custom',text:'Use warmer colors'}}});
    expect(result.prompts[1]).toContain('a red door'); expect(result.prompts[1]).toContain('Also shown:'); expect(result.warnings).toContain('Beberapa bagian diringkas agar prompt tidak terlalu panjang.'); expect(result.prompts[2]).toContain('Change the headline to "New title"'); expect(result.prompts[2]).toContain('Remove the setting.'); expect(result.prompts[2]).toContain('Use warmer colors.');
  });
  it('upgrades legacy analyses and builds a text-only refine request',async()=>{
    const {upgradeAnalysis,analysisSchemaV1,buildRefineRequest,parts}=await import('./reverse.ts'); const {elements:_,...rest}=crosswalk;
    const v1=analysisSchemaV1.parse({...rest,subject:{description:'adult',pose:'standing',expression:''},outfit:['shirt'],graphics:['paper']}); const a=upgradeAnalysis(v1);
    expect(a.subject?.appearances[0]?.pose).toBe('standing'); expect(a.elements[0]?.kind).toBe('graphic'); expect(assemble(a,{...input,replace:[]}).prompts[1]).toContain('Wearing shirt.');
    const req=buildRefineRequest(parts(a,input)[0]!, 'a person',a,'focus'); expect(req.images).toEqual([]); expect(req.prompt).toContain('focus'); expect(()=>toStrictJsonSchema(req.schema)).not.toThrow();
  });
});

it('assembles each permitted mode and edit-instruction variant', async()=>{
 const {parts,editInstruction}=await import('./reverse.ts');
 const a:Analysis={...poster,elements:[{kind:'panel',description:'photo panel',locations:['left']},{kind:'prop',description:'coffee cup',locations:['desk']},{kind:'figure',description:'silhouette',locations:['street']},{kind:'scenery',description:'tree',locations:['right']},{kind:'graphic',description:'red circle',locations:[]}],direction:'original direction'};
 for(const p of parts(a,input)) for(const mode of p.modes) {
  const setting={mode,...(mode==='custom'?{text:'replacement'}:{})}; const configured={...input,parts:{[p.id]:setting}}; const result=assemble(a,configured);
  expect(result.prompts).toHaveLength(editInstruction(a,configured) && (mode==='custom' || mode!==p.defaultMode) ? 3 : 2);
  if(mode==='custom' && p.group!=='subject') expect(result.prompts[1]).toContain('replacement');
 }
 const configured={...input,parts:{'pose:0':{mode:'custom' as const,text:'jumping'},'element:0':{mode:'placeholder' as const},'element:4':{mode:'remove' as const},'text:0':{mode:'keep' as const},direction:{mode:'custom' as const,text:'Use warm light'}}};
 const instruction=editInstruction(a,configured); expect(instruction).toContain('Change the pose of the subject to jumping.'); expect(instruction).toContain('Replace photo panel (left) with [PANEL 1].'); expect(instruction).toContain('Remove red circle.'); expect(instruction).not.toContain('Change the headline to "MARIA"'); expect(instruction).toContain('Use warm light.'); expect(instruction).toContain('Keep everything else unchanged');
});

describe('reverse regressions', () => {
 it('matches the original v1 assembler for legacy default options', async()=>{
  const current=await import('./reverse.ts'); const {assemble:old}=await import('./__fixtures__/reverse-v1.ts');
  const v1={...crosswalk,subject:{description:'Adult',pose:'Standing',expression:'Calm'},outfit:Array.from({length:10},(_,i)=>`garment ${i+1}`),graphics:Array.from({length:7},(_,i)=>`shape ${i+1}`),text:[{content:'SALE, ',role:'headline',placement:'top',typography:'bold'},{content:'FIRST',role:'brand',placement:'bottom',typography:'sans'},{content:'SECOND',role:'brand',placement:'bottom',typography:'sans'}]};
  const {elements:_,...legacy}=v1;
  for(const options of [{},{replace:[]},{replace:['outfit','scene','text']},{ownBrand:true},{savedCharacter:{identity:'Dr. Nala, CEO'}}] as Partial<Input>[]) {
   expect(current.assemble(current.upgradeAnalysis(current.analysisSchemaV1.parse(legacy)),{...input,...options}).prompts.slice(0,2)).toEqual(old(legacy as never,{...input,...options} as never).prompts);
  }
  expect(current.assemble(current.upgradeAnalysis(current.analysisSchemaV1.parse(legacy)),{...input,replace:[]}).prompts[0]).not.toContain('shape 6');
  expect(current.assemble({...crosswalk,elements:Array.from({length:7},(_,i)=>({kind:'graphic' as const,description:`shape ${i+1}`,locations:[]}))},input).prompts[0]).toContain('shape 6');
 });
 it('ignores stale settings, protects brands, and reports precise changed spans',async()=>{
  const {parts,editInstruction,validateParts,stalePartsWarning}=await import('./reverse.ts');
  const a:Analysis={...crosswalk,scene:'',elements:[{kind:'graphic',description:'tape',locations:[]}],text:[{content:'BRAND',role:'brand',placement:'top',typography:'bold'}]};
  const stale={...input,parts:{scene:{mode:'custom' as const,text:'beach'},'element:0':{mode:'placeholder' as const},'text:0':{mode:'keep' as const}}};
  expect(()=>validateParts(a,input,stale.parts)).toThrow(); expect(assemble(a,stale).warnings?.filter(x=>x===stalePartsWarning)).toHaveLength(1); expect(editInstruction(a,stale)).toBe(editInstruction(a,{...input,parts:{}}));
  expect(parts(a,input).find(p=>p.id==='text:0')?.modes).not.toContain('keep'); expect(parts(a,{...input,ownBrand:true}).find(p=>p.id==='text:0')?.modes).toContain('keep');
  const result=assemble(a,{...input,parts:{'text:0':{mode:'custom',text:'ACME'}}});
  expect(result.changes?.map(c=>[c.part,result.prompts[c.panel]!.slice(c.start,c.end)])).toEqual([['text:0','Render the text "ACME" in bold, top.']]);
 });
 it('formats roles, shared locations, element numbering, directions and grouped summaries',async()=>{
  const {editInstruction,parts}=await import('./reverse.ts');
  const a:Analysis={...crosswalk,subject:{description:'adult',appearances:[{location:'Center',pose:'Standing',expression:''},{location:'Left',pose:'Sitting',expression:''}]},outfit:[{description:'shirt',locations:['worn by the subject','flat-lay']},{description:'pants',locations:[]}],scene:'street',text:[{content:'old',role:'body',placement:'top',typography:''}],elements:[{kind:'prop',description:'cup',locations:[]},{kind:'panel',description:'city',locations:['left','right']},{kind:'panel',description:'alley',locations:[]}],direction:'original'};
  expect(parts(a,input).find(p=>p.id==='element:2')?.label).toBe('Panel 2');
  const configured:Input={...input,replace:['outfit','scene','text'],parts:{subject:{mode:'custom',text:'robot'},'outfit:0':{mode:'custom',text:'jacket'},'outfit:1':{mode:'keep'},scene:{mode:'custom',text:'beach'},'text:0':{mode:'custom',text:'new'},'element:1':{mode:'placeholder'},direction:{mode:'custom',text:'use warm light'}}};
  const r=assemble(a,configured); const edit=editInstruction(a,configured);
  for(const fragment of ['Replace the subject with robot.','Replace the subject\'s outfit with jacket.','Replace the setting with beach.','Change the body text to "new"','Replace city (left, right) with [PANEL 1].','Use warm light.']) expect(edit).toContain(fragment);
  expect(r.prompts[0]).toContain('Panel: city, left, also shown as right; alley.'); expect(r.prompts[1]).toContain('Wearing jacket, also shown as flat-lay.'); expect(r.prompts[1]).toContain('Shown 2 times: center, standing; left, sitting.');
  expect(editInstruction(a,{...input,replace:[],parts:{'text:0':{mode:'custom',text:'new'}}})).toContain('Change the text "old" to "new"');
  expect(editInstruction(a,{...input,parts:{direction:{mode:'remove'}}})).not.toContain('original');
  const long={...a,elements:Array.from({length:30},(_,i)=>({kind:(i%2?'prop':'panel') as 'prop'|'panel',description:`item ${i} with multiple visual details and more objects surrounding it`,locations:[]}))};
  const summary=assemble(long,input).prompts[1]!; expect(summary).toMatch(/Also shown: 15 photo panels — .*; 15 props — /);
 });
 it('includes shared safety in refinement',async()=>{const {parts,buildRefineRequest}=await import('./reverse.ts'); const {safety}=await import('./shared.ts'); expect(buildRefineRequest(parts(crosswalk,input)[0]!,'person',crosswalk).system).toContain(safety);});
});

it('renders each part mode and its edit instruction consistently',async()=>{
 const {editInstruction}=await import('./reverse.ts');
 const a:Analysis={...crosswalk,subject:{description:'person',appearances:[{location:'center',pose:'standing',expression:''}]},outfit:[{description:'shirt',locations:[]}],scene:'street',elements:[{kind:'panel',description:'city',locations:['left']},{kind:'graphic',description:'tape',locations:['top']}],text:[{content:'Old, ',role:'headline',placement:'top',typography:'bold'}],direction:'original'};
 const cases:Array<[Input['parts'],string,string]>=[
  [{subject:{mode:'custom',text:'robot'}},'Subject: robot, standing.','Replace the subject with robot.'],
  [{'pose:0':{mode:'placeholder'}},'Subject: [SUBJECT], [POSE 1].','Change the pose of the subject in center to [POSE 1].'],
  [{'outfit:0':{mode:'custom',text:'jacket'}},'Wearing jacket.','Replace the subject\'s outfit with jacket.'],
  [{'outfit:0':{mode:'remove'}},'Setting: street.','Remove the subject\'s outfit.'],
  [{scene:{mode:'placeholder'}},'Setting: [SCENE].','Replace the setting with [SCENE].'],
  [{scene:{mode:'custom',text:'beach'}},'Setting: beach.','Replace the setting with beach.'],
  [{scene:{mode:'remove'}},'Composition:','Remove the setting.'],
  [{'element:0':{mode:'placeholder'}},'Panel: [PANEL 1], left.','Replace city (left) with [PANEL 1].'],
  [{'element:0':{mode:'custom',text:'ocean'}},'Panel: ocean, left.','Replace city (left) with ocean.'],
  [{'element:0':{mode:'remove'}},'Graphic elements: tape, top.','Remove city (left).'],
  [{'element:1':{mode:'remove'}},'Panel: city, left.','Remove tape (top).'],
  [{'text:0':{mode:'custom',text:'New'}},'Render the text "New" in bold, top.','Change the headline to "New"'],
  [{'text:0':{mode:'remove'}},'Avoid:','Remove the headline.'],
  [{direction:{mode:'custom',text:'use blue'}},'Direction: use blue.','Use blue.'],
 ];
 for(const [parts,template,edit] of cases) {const options={...input,parts}; const result=assemble(a,options); expect(result.prompts[1],JSON.stringify(parts)).toContain(template); expect(editInstruction(a,options),JSON.stringify(parts)).toContain(edit);}
});



it('shows Instruksi edit only after a part is changed, measured against the original image', () => {
 const untouched=assemble(crosswalk,input);
 expect(untouched.prompts).toHaveLength(2);
 const posed=assemble(crosswalk,{...input,parts:{'pose:0':{mode:'custom',text:'jumping'}}});
 expect(posed.prompts).toHaveLength(3);
 expect(posed.prompts[2]).toContain('[SUBJECT]');
 expect(posed.prompts[2]).toContain('jumping');
});

it('builds edit instructions against the original image, independently of template highlights', async()=>{
 const {editInstruction}=await import('./reverse.ts');
 const a:Analysis={...crosswalk,outfit:[],text:[]};
 const options:Input={...input,parts:{subject:{mode:'keep'}}};
 const result=assemble(a,options);
 expect(editInstruction(a,options)).toBe('');
 expect(result.prompts).toHaveLength(2);
 expect(result.changes?.some(c=>c.part==='subject')).toBe(true);
 const outfits:Analysis={...a,outfit:[{description:'shirt',locations:[]},{description:'pants',locations:[]},{description:'hat',locations:[]}]};
 const edit=editInstruction(outfits,{...input,parts:{subject:{mode:'keep'},'outfit:0':{mode:'custom',text:'jacket'},'outfit:1':{mode:'keep'},'outfit:2':{mode:'custom',text:'cap'}}});
 expect(edit).toContain("Change the subject's outfit to: jacket, cap.");
 expect(edit).not.toContain('pants');
 const text:Analysis={...a,text:[{content:'Old',role:'headline',placement:'top',typography:'bold'}]};
 expect(editInstruction(text,{...input,parts:{subject:{mode:'keep'},'text:0':{mode:'keep'}}})).toBe('');
});

describe("bounding boxes", () => {
  it("accepts old analyses and validates coordinate arrays", () => {
    expect(analysisSchema.safeParse(crosswalk).success).toBe(true);
    expect(analysisSchema.safeParse({...crosswalk, subject:{...crosswalk.subject!, appearances:[{...crosswalk.subject!.appearances[0], box:[1, "bad", 4, 5]}]}}).success).toBe(false);
    expect(buildAnalysisRequest(input).schema.safeParse(crosswalk).success).toBe(true);
    expect(buildAnalysisRequest(input, true).schema.safeParse(crosswalk).success).toBe(false);
    expect(buildAnalysisRequest(input).system).not.toContain("give a box");
    expect(buildAnalysisRequest(input, true).system).toContain("give a box");
    expect(() => toStrictJsonSchema(buildAnalysisRequest(input, true).schema)).not.toThrow();
    expect(() => toStrictJsonSchema(buildSlotRequest("elements", input, crosswalk).schema)).not.toThrow();
  });
  it("maps and clamps boxes, dropping degenerate and malformed boxes without changing prompts", () => {
    const value: Analysis = {...poster, subject:{description:"person", appearances:[{location:"left",pose:"standing",expression:"",box:[-10,20,300,1100]},{location:"right",pose:"sitting",expression:"",box:[400,50,800,900]}]}, outfit:[{description:"shirt",locations:["worn", "flat lay"],boxes:[[0,0,300,500],[600,600,1100,900]]}], elements:[{kind:"prop",description:"cup",locations:["left","right"],boxes:[[9,9,9,20],[1,2,3]]}], text:[{content:"HELLO",role:"headline",placement:"top",typography:"bold",box:[5,6,90,100]}]};
    const p = parts(value,input); const get=(id:string)=>p.find(x=>x.id===id)?.regions;
    expect(get("subject")).toEqual([{box:[0,20,300,1000],location:"left"},{box:[400,50,800,900],location:"right"}]);
    expect(get("pose:0")).toBeUndefined();
    expect(get("outfit:0")).toEqual([{box:[0,0,300,500],location:"worn"},{box:[600,600,1000,900],location:"flat lay"}]);
    expect(get("element:0")).toBeUndefined(); expect(get("text:0")).toEqual([{box:[5,6,90,100],location:"top"}]);
    expect(get("scene")).toBeUndefined(); expect(get("direction")).toBeUndefined();
    const without = {...value,subject:{...value.subject!,appearances:value.subject!.appearances.map(({box:_,...a})=>a)},outfit:value.outfit.map(({boxes:_,...o})=>o),elements:value.elements.map(({boxes:_,...e})=>e),text:value.text.map(({box:_,...t})=>t)};
    expect(assemble(value,input)).toEqual(assemble(without,input));
  });
  it("preserves location pairing and tolerates unequal lengths", () => {
    const value: Analysis = {...poster, outfit:[{description:"coat", locations:["first", "", "third"], boxes:[null, [1,2,3,4], [5,6,7,8], [9,10,11,12]]}]};
    expect(parts(value,input).find(p=>p.id==="outfit:0")?.regions).toEqual([
      {box:[1,2,3,4], location:""}, {box:[5,6,7,8], location:"third"}, {box:[9,10,11,12], location:""},
    ]);
  });
  it("trims dense outputs with warnings", () => {
    const value: Analysis = {...poster, elements:Array.from({length:41},()=>({kind:"prop",description:"cup",locations:[]})), outfit:Array.from({length:13},()=>({description:"coat",locations:[]}))};
    expect(buildAnalysisRequest(input).schema.safeParse(value).success).toBe(true);
    const result = assemble(value,input);
    expect(result.warnings).toContain("Elemen dibatasi 40; sisanya diabaikan.");
    expect(result.warnings).toContain("Outfit dibatasi 12; sisanya diabaikan.");
    expect(parts(value,input).filter(p=>p.group==="element")).toHaveLength(40);
  });
  it("omits geometry from slot and refinement context", async () => {
    const {buildRefineRequest} = await import("./reverse.ts");
    const value: Analysis = {...poster, outfit:[{description:"coat",locations:["left"],boxes:[[1,2,3,4]]}]};
    const part=parts(value,input).find(p=>p.id==="outfit:0")!;
    for (const prompt of [buildSlotRequest("outfit",input,value,true).prompt, buildRefineRequest(part,"red",value).prompt]) {
      expect(prompt).not.toMatch(/"(?:box|boxes|regions)":/);
    }
    expect(buildSlotRequest("outfit",input,value).schema.safeParse({outfit:value.outfit.map(({boxes:_,...o})=>o),refusal:null}).success).toBe(true);
    expect(buildSlotRequest("outfit",input,value,true).schema.safeParse({outfit:value.outfit,refusal:null}).success).toBe(true);
  });

});


describe("reverse assembly fixes", () => {
  it.each([1, 2])("uses the same outfit tokens in template and edit instructions for %i items", count => {
    const a: Analysis = {...crosswalk, outfit: Array.from({length: count}, (_, i) => ({description: `garment ${i}`, locations: []}))};
    const result = assemble(a, {...input, parts: {'pose:0': {mode: 'placeholder'}}});
    const tokens = count === 1 ? ['[OUTFIT]'] : ['[OUTFIT 1]', '[OUTFIT 2]'];
    for (const token of tokens) { expect(result.prompts[1]).toContain(token); expect(result.prompts[2]).toContain(token); }
  });
  it('treats a single outfit location as a location, not another depiction', () => {
    const a: Analysis = {...crosswalk, outfit: [{description:'a black top', locations:['lower frame']}]};
    const r = assemble(a, {...input, replace: []});
    expect(r.prompts[0]).toContain('Wearing a black top, lower frame.');
    expect(r.prompts[1]).not.toContain('also shown as lower frame');
  });
  it('merges unchanged elements of each kind while preserving changed spans', () => {
    const elements: Analysis['elements'] = ['panel','prop','figure','scenery'].flatMap(kind => [
      {kind: kind as 'panel'|'prop'|'figure'|'scenery', description: `${kind} one`, locations:['center']},
      {kind: kind as 'panel'|'prop'|'figure'|'scenery', description: `${kind} two`, locations:['foreground']},
      {kind: kind as 'panel'|'prop'|'figure'|'scenery', description: `${kind} three`, locations:[]},
    ]);
    const r = assemble({...crosswalk, elements}, {...input, parts: {'element:11': {mode:'custom',text:'new building'}}});
    for (const kind of ['Panel','Prop','Figure','Scenery']) expect(r.prompts[1]).toContain(`${kind}: ${kind.toLowerCase()} one, center; ${kind.toLowerCase()} two, foreground`);
    const c = r.changes!.find(c => c.part === 'element:11')!;
    expect(r.prompts[1]!.slice(c.start,c.end)).toBe('Scenery: new building.');
  });
  it('does not introduce a subject into subjectless outfit edits and instructs the model accordingly', () => {
    const a: Analysis = {...crosswalk, subject:null, outfit:[{description:'a coat', locations:[]}], style:{composition:'vertical framing',camera:'eye level',lighting:'daylight',color:'muted',texture:'paper',mood:'quiet'}, anchors:[], scene:'street', text:[], elements:[]};
    const r = assemble(a, {...input, parts:{'outfit:0':{mode:'custom',text:'a jacket'}}});
    expect(r.prompts.join(' ')).not.toMatch(/the subject/i);
    expect(r.prompts[2]).toContain('Replace the outfit with a jacket.');
    expect(buildAnalysisRequest(input).system).toContain('When subject is null, do not refer to a subject in anchors or any style field.');
  });
  it('attributes independent subject and pose spans precisely', () => {
    const r = assemble(crosswalk, {...input, parts:{subject:{mode:'custom',text:'a robot'}, 'pose:0':{mode:'placeholder'}}});
    expect(r.changes!.map(c => [c.part, r.prompts[1]!.slice(c.start,c.end)])).toEqual([['subject','a robot'],['pose:0','[POSE 1]']]);
    const poseOnly = assemble(crosswalk, {...input, parts:{'pose:0':{mode:'placeholder'}}});
    expect(poseOnly.changes!.map(c => [c.part, poseOnly.prompts[1]!.slice(c.start,c.end)])).toEqual([['pose:0','[POSE 1]']]);
  });
  it('marks every removed part at a zero-width position without adding prompt text', () => {
    const a: Analysis = {...crosswalk, outfit:[{description:'shirt',locations:[]}], elements:[{kind:'prop',description:'cup',locations:[]},{kind:'graphic',description:'tape',locations:[]}], text:[{content:'title',role:'headline',placement:'top',typography:'bold'}]};
    const r = assemble(a, {...input, notes:'original', parts:{'outfit:0':{mode:'remove'},scene:{mode:'remove'},'element:0':{mode:'remove'},'element:1':{mode:'remove'},'text:0':{mode:'remove'},direction:{mode:'remove'}}});
    const removed=r.changes!.filter(c => c.removed);
    expect(removed.map(c=>c.part)).toEqual(['outfit:0','scene','element:0','element:1','text:0','direction']);
    for (const c of removed) {expect(c.start).toBe(c.end); expect(c.start).toBeLessThanOrEqual(r.prompts[1]!.length);}
    expect(r.prompts[1]).not.toMatch(/shirt|Setting:|Prop:|Graphic elements:|Render the text|Direction:/);
    expect(r.prompts[1]).not.toMatch(/  /);
  });
});
