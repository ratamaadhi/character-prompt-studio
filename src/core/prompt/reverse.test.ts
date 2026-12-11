import { describe, expect, it } from "vitest";
import { toStrictJsonSchema } from "../runner/run-structured.ts";
import { analysisSchema, assemble, buildAnalysisRequest, buildSlotRequest, type Analysis, type Input } from "./reverse.ts";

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
    expect(() => toStrictJsonSchema(analysisSchema)).not.toThrow();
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
    expect(template).toContain("Wearing [OUTFIT].");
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
    const [replica, template] = assemble({ ...crosswalk, direction: "make the subject wear a red hijab" }, input).prompts;
    expect(template).toContain("Direction: make the subject wear a red hijab.");
    expect(replica).not.toContain("Direction");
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
    expect(result.prompts[1]).toContain("Shown 3 times:"); expect(result.prompts[1]).toContain("red trousers, worn by the subject, flat-lay lower right"); expect(result.prompts[1]).toContain("[POSE 2]"); expect(result.prompts[2]).toContain("subject's outfit");
    for(const c of result.changes!) expect(result.prompts[c.panel]!.slice(c.start,c.end)).toBeTruthy();
  });
  it.each([['cityscape',[{kind:'figure' as const,description:'tiny silhouettes',locations:['street']}]],['empty alley',[]],['POV coffee',[{kind:'figure' as const,description:'hand holding coffee',locations:['foreground']}]]])('omits a subject for %s',(_name,elements)=>{
    const result=assemble({...crosswalk,subject:null,outfit:[],elements},input); expect(result.prompts.join(' ')).not.toContain('[SUBJECT]'); expect(result.prompts.join(' ')).not.toContain('Subject:');
  });
  it('validates allowed modes, custom text, watermark, and brand defaults',async()=>{
    const {parts,validateParts}=await import('./reverse.ts'); const a={...poster,elements:[{kind:'figure' as const,description:'hand',locations:[]}]}; const all=parts(a,input);
    expect(all.find(p=>p.id==='element:0')?.modes).not.toContain('placeholder'); expect(all.some(p=>p.original.includes('agency_27'))).toBe(false);
    expect(()=>validateParts(a,input,{'element:0':{mode:'placeholder'}})).toThrow(/Mode/); expect(()=>validateParts(a,input,{'outfit:0':{mode:'custom',text:' '}})).toThrow(/wajib/); expect(()=>validateParts(a,input,{'pose:99':{mode:'keep'}})).toThrow(/dikenal/);
    expect(parts(a,{...input,ownBrand:true}).find(p=>p.id==='text:2')?.defaultMode).toBe('keep');
  });
  it('builds edit instructions and retains changed elements during summarization',()=>{
    const elements=Array.from({length:40},(_,i)=>({kind:'panel' as const,description:`panel ${i} with many visual details and objects in view`,locations:[]}));
    const a={...poster,elements}; const result=assemble(a,{...input,parts:{'element:0':{mode:'custom',text:'a red door'},'text:0':{mode:'custom',text:'New title'},scene:{mode:'remove'},direction:{mode:'custom',text:'Use warmer colors'}}});
    expect(result.prompts[1]).toContain('a red door'); expect(result.prompts[1]).toContain('Also shown:'); expect(result.warnings).toContain('Beberapa bagian diringkas agar prompt tidak terlalu panjang.'); expect(result.prompts[2]).toContain('Change the headline to "New title"'); expect(result.prompts[2]).toContain('Remove a busy city crosswalk'); expect(result.prompts[2]).toContain('Use warmer colors.');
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
  expect(result.prompts).toHaveLength(mode==='custom'||mode!==p.defaultMode?3:2);
  if(mode==='custom' && p.group!=='subject') expect(result.prompts[1]).toContain('replacement');
 }
 const configured={...input,parts:{'pose:0':{mode:'custom' as const,text:'jumping'},'element:0':{mode:'placeholder' as const},'element:4':{mode:'remove' as const},'text:0':{mode:'keep' as const},direction:{mode:'custom' as const,text:'Use warm light'}}};
 const instruction=editInstruction(a,configured); expect(instruction).toContain('Change the pose of the subject to jumping.'); expect(instruction).toContain('Replace photo panel, left with [PANEL 1].'); expect(instruction).toContain('Remove red circle.'); expect(instruction).toContain('Change the headline to "MARIA"'); expect(instruction).toContain('Use warm light.'); expect(instruction).toContain('Keep everything else unchanged');
});
