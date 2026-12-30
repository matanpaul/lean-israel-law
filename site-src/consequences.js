const el = id => document.getElementById("audit-" + id);
const tr = (he,en) => document.documentElement.lang === "he" ? he : en;
const num = n => n.toLocaleString("en-US");
const labels = () => ({
  separate:tr("הכרעות נפרדות","Separate decisions"),
  open:tr("סתירה פתוחה","Open conflict"),
  blocked:tr("הוכרעה לפי קדימות","Resolved by priority"),
  exclusive:tr("לא חלים יחד","Cannot fire together")
});
const topics = () => ({
  "zjoin.unemployment_voluntary_stop":tr("עזיבה מרצון ודמי אבטלה","Voluntary departure and unemployment benefits"),
  "zjoin.guided_tour_hearing_system":tr("מערכת עזר לשמיעה בסיור","Hearing assistance on a guided tour"),
  "planning_member.cast_vote_on_matter":tr("הצבעה מכרעת ועניין אישי","A tie-breaking vote and a personal interest"),
  "permit_applicant.pay_permit_fee":tr("אגרת שינוי תוכנית ופטור לרשות מקומית","An amendment fee and a local authority exemption"),
  "stair_door.allow_reentry_under_32114":tr("חזרה מחדר מדרגות בבניין מגורים","Reentry from a residential stairwell"),
  "residential_door.selected_general_requirement_applies":tr("חריג לדרישה כללית בדלת מגורים","Exception to a general residential door requirement"),
  "bank.collect_fee":tr("גביית עמלה על שינוי מועד פירעון","Charging a repayment date change fee"),
  "buyer.rely_on_defect":tr("הסתמכות על פגם שהיה ידוע לקונה","Relying on a defect the buyer knew about"),
  "contract.formed_on_original_offer":tr("פקיעת הצעה וקיבול שהתעכב","Lapse of an offer and delayed acceptance"),
  "employer.employ_child":tr("עבודת נוער בחופשה במקום מסוכן","Vacation work in a designated hazardous place"),
  "insurer.pay_benefits":tr("מרמה בתביעת ביטוח חיים","Fraud in a life insurance claim"),
  "mistaken_party.rescind_for_error":tr("ביטול חוזה בשל טעות סופר","Rescinding a contract over a clerical error"),
  "seller.accept_apartment_payment":tr("שובר תשלום ובטוחות לרוכש דירה","Payment vouchers and apartment buyer protections")
});
const modes = () => ({
  duty:tr("חובה","Duty"), forbid:tr("איסור","Prohibition"), permit:tr("היתר","Permission"),
  exempt:tr("פטור","Exemption"), right:tr("זכות","Right"), deny:tr("שלילת זכות","Denial"),
  holds:tr("קביעה","Affirmation"), excludes:tr("שלילה","Exclusion")
});
function add(parent, tag, value, cls) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (cls) node.className = cls;
  parent.append(node);
  return node;
}
function clear(id) {
  el(id).replaceChildren();
  return el(id);
}
const input = el("search"), filter = el("filter");
let data, limit = 30;
const pairLink = p => data.links.find(l => l.atom === p.atom && p.keys.includes(l.winner) && p.keys.includes(l.loser));
const byId = key => data.rules[key];
const linkRoot = () => "https://github.com/matanpaul/lean-israel-law/blob/" + data.revision + "/contributions/";

function rule(parent,key) {
  const r = byId(key);
  const box = add(parent,"div",undefined,"audit-rule");
  const [rev,line] = key.slice(1).split("L");
  add(box,"a",key,"link").href = linkRoot() + "drafts/" + key + ".json";
  add(box,"span"," · ");
  const source = add(box,"a",r.title + " · §" + r.section,"link");
  source.href = linkRoot() + "sources/" + rev + ".txt#L" + line;
  source.dir = "auto";
  add(box,"blockquote",r.quote).dir = "rtl";
  add(box,"p",r.effect).dir = "auto";
  if (r.wordingReview) {
    const note=add(box,"a",tr("הערה על נוסח הטיוטה","Draft wording under review"),"link");
    note.href="#audit-language-note";
    note.onclick=()=>{el("language-note").open=true;};
  }
  if (key==="R3039498L489") {
    add(box,"a",tr("סייג תחולה · הסעיף מתבטל לפני תחילתו","Timing limitation · repeal precedes commencement"),"link").href="?lead=30325";
  }
  if (key==="R2966242L58" || key==="R2966242L61") {
    add(box,"a",tr("לבדיקה של בסיס השכר והמקדמות","Review the wage basis and advances"),"link").href="?lead=6061";
  }
  if (r.priorityAssessment === "no_opposing_mapping") {
    add(box,"p",tr("לא נמצא מיפוי לתוצאה מנוגדת. לא נקבעה קדימות.","No opposing outcome mapped. No priority assigned."));
  }
  if (r.revisionTest30 || r.revisionTest29) {
    const t=r.revisionTest30 || r.revisionTest29, title={
      equivalent:tr("תנאי הפעלה שקולים","Equivalent triggers"),
      narrower:tr("תנאי הפעלה מצומצם יותר","Narrower trigger"),
      broader:tr("תנאי הפעלה רחב יותר","Broader trigger"),
      both:tr("שינוי בשני הכיוונים","Differences in both directions")
    };
    add(box,"strong",title[t.outcome]);
    if (t.added.length || t.removed.length) add(box,"p",tr("קלטים עצמאיים בגרסה אחת בלבד","Inputs unique to either version")+" · "+[...t.added,...t.removed].join(", "));
    if (t.guard) {
      add(box,"p",tr("התנאי החדש שקול לתנאי הישן בצירוף הדרישה הבאה","The new trigger is equivalent to the old trigger plus this requirement"));
      add(box,"pre",t.guard).dir="ltr";
      add(box,"pre","Revisions30.lean · Revision30."+key+".exactGuard · pair"+t.proof+"_{11,10,01,00}");
    } else add(box,"pre","expansion29/Revisions29.lean · Revision29."+key+"."+
      (t.clock ? t.clock.proof.join(" · ") : "pair"+t.proof+"_{11,10,01,00}"));
    if (t.clock) add(box,"p",tr("השוואה לפי המאוחרת מבין שתי המסירות. התאמה לפי שם הקלט בלבד אינה מספיקה.",
      "Equivalence uses the later delivery. Matching names alone leaves the elapsed times independent."));
    add(box,"a",tr("גרסה קודמת","Previous draft"),"link").href =
      "https://github.com/matanpaul/lean-israel-law/blob/"+(t.guard ? data.wave.previous : data.history.wave.previous)+"/contributions/drafts/"+key+".json";
  }
  if (["R3099039L1083","R3102746L2463"].includes(key)) add(box,"pre","Consequences.lean · overrun_"+key);
  if (r.basis) add(box,"small",tr("בסיס הסיווג המקומי המוצע · ","Provisional local classification · ") + r.basis);
  const revised = data.pairs.find(p => p.review?.projection?.key === key)?.review.projection;
  if (revised) add(box,"small",tr("תוצאה במיפוי המקורי","Original mapping"));
  add(box,"pre",r.when + "\n→ " + r.conclusions.map(([m,a]) => m + "  " + a).join("\n→ "));
  if (revised) {
    add(box,"small",tr("תוצאה לאחר הבדיקה","Reviewed consequence"));
    add(box,"pre","→ " + revised.mode + "  " + revised.atom);
  }
  add(box,"small",r.limits).dir = "auto";
}
function witness(parent, facts) {
  add(parent,"pre",Object.entries(facts).map(([key,values]) =>
    key + "\n" + Object.entries(values).map(([n,v]) => "  " + n + " = " + v).join("\n")).join("\n\n"));
}
function review(parent,p) {
  const r = p.review;
  const type = {
    case:tr("קדימות לפי הנמקת בית המשפט","Priority from judicial reasoning"),
    statutory:tr("קדימות לפי פרשנות החוק","Priority inferred from legislation"),
    open:tr("השאלה נשארה פתוחה","Question left open"),
    guard:tr("תנאי תחולה מדויק יותר","Narrowed conditions"),
    separate:tr("הפרדת התוצאות","Separate decisions")
  };
  const box = add(parent,"div",undefined,"audit-review");
  add(box,"h3",type[r.treatment]);
  if (document.documentElement.lang === "he") add(box,"p",r.he);
  const analysis = add(box,"div");
  analysis.lang = "en";
  analysis.dir = "ltr";
  add(analysis,"p",r.analysis);
  if (r.scope) {
    for (const [title,key] of [["Legislative history","history"],["What the courts decided","case"],
      ["How the model applies it","recommendation"]]) {
      add(analysis,"h4",title);
      add(analysis,"p",r[key]);
    }
    if (r.limits) add(analysis,"p",r.limits);
    add(analysis,"h4","Conditions for this priority");
    const conditions = add(analysis,"ul");
    for (const value of Object.values(r.scope)) add(conditions,"li",value);
    add(analysis,"h4","What changes the result?");
    add(analysis,"p",r.comparison);
    add(analysis,"p","If a condition is unconfirmed, leave the case for review. Switching off this priority reproduces the earlier overlap.");
  } else {
    add(analysis,"p",r.case);
    add(analysis,"p",r.recommendation);
  }
  if (r.projection) add(box,"pre",r.projection.key + " → " + r.projection.mode + "  " + r.projection.atom);
  add(box,"h3",tr("חקיקה ופסיקה","Legislation and case law"));
  for (const {label,url} of r.sources) {
    const link = add(box,"a",label,"link");
    link.href = url;
    link.dir = "ltr";
    link.lang = "en";
  }
}
function pair(parent,p) {
  const edge = pairLink(p), binding = data.bindings[p.atom];
  add(parent,"a",tr("קישור לזוג הזה","Link to this pair"),"link").href = "?pair=" + p.keys.join("-");
  if (p.review) review(parent,p);
  const applied = edge.basis !== "candidate";
  add(parent,"h3",p.review?.projection ? tr("ההשוואה המקורית","Original comparison") : tr("סוגיה משותפת","Shared issue"));
  add(parent,"pre",p.atom + "\n" + p.keys.map((key,i) => key + "  " + modes()[p.modes[i]]).join("\n"));
  add(parent,"p",binding.reason).dir = "auto";
  if (applied || !p.review) {
    add(parent,"h3",applied ? tr("קדימות במודל","Priority in the model") : tr("הצעת קדימות שלא הופעלה","Proposed priority, inactive"));
    add(parent,"pre",edge.winner + "  ≻  " + edge.loser);
    if (!p.review) add(parent,"p",edge.reason).dir = "auto";
  }
  const facts = p.effective || p.raw;
  if (facts && !p.review?.projection) {
    add(parent,"h3",p.effective ? tr("מקרה שנותר אחרי קדימות","Witness after priorities") : tr("מקרה לפני קדימות","Witness before priorities"));
    witness(parent,facts);
  }
  if (p.firstWitness) {
    const first = add(parent,"details");
    add(first,"summary",tr("המקרה לאחר הבדיקה הראשונה","Witness after the first review"));
    witness(first,p.firstWitness);
  }
  if (p.original) {
    const original = add(parent,"details");
    add(original,"summary",tr("הדוגמה המקורית לפני הבדיקה","Original witness before review"));
    witness(original,p.original);
  }
  add(parent,"h3",tr("תנאים משותפים","Shared constraints"));
  add(parent,"pre",binding.conditions.join("\n\n"));
  add(parent,"h3",tr("משפטים בקובץ ההוכחות","Theorems in the proof file"));
  const proofs = ["raw" + p.id];
  if (p.raw) proofs.push("effective" + p.id);
  if (p.original) proofs.unshift("Original.effective" + p.id);
  if (p.firstWitness) {
    proofs.push("FirstReview.effective" + p.id, "scope" + p.id, p.id === 14 ? "noticeAndKnowledge" : "grossAndPayable");
  }
  if (p.review?.winner || (/^(update30|update29|zjoin|xplan|xlaw|ydeep|zwave|zsame|zfocus|zcross|zlegal|zzalpha|zzbeta|zzgamma|zzdelta|zzza|zzzb|zzzc)\./.test(p.atom) && p.verdict === "blocked")) proofs.push("override" + p.id, "control" + p.id);
  if (p.review?.projection) proofs.push("joint" + p.id);
  if (/^update(29|30)\./.test(p.atom) || (p.review?.condition && !applied) || (/^z(same|focus|cross|legal|zalpha|zbeta|zgamma|zdelta|zza|zzb|zzc)\./.test(p.atom) && p.verdict === "exclusive")) proofs.push("reachable" + p.id + "_0", "reachable" + p.id + "_1");
  add(parent,"pre","Consequences.lean  ·  " + proofs.join("  ·  "));
  for (const key of p.keys) rule(parent,key);
}
function focusRule(key) {
  filter.value = "rules";
  input.value = key;
  limit = 30;
  list(new Set([key]));
  const target = document.getElementById(key);
  target.querySelector("summary").focus({preventScroll:true});
  target.scrollIntoView({block:"start"});
}
function jump(parent,key) {
  const b = add(parent,"button",key,"link");
  b.dir = "ltr";
  b.onclick = () => focusRule(key);
}
const riskNames=()=>({
  gaps:tr("פערי הגנה","Protection gaps"), loopholes:tr("פרצות אפשריות","Possible loopholes"),
  duties:tr("קיום חובות","Feasibility"), cycles:tr("תלות מעגלית","Circular dependencies")
});
let currentRisk="gaps", currentCase="";
function riskPanel() {
  const names=riskNames(), tabs=clear("risk-tabs"), links=clear("risk-links");
  const box=clear("risk-cases"), report=data.risks[currentRisk], s=report.summary;
  for (const [id,label] of Object.entries(names)) {
    const tab=add(tabs,"button",label);
    tab.setAttribute("aria-pressed",String(id===currentRisk));
    tab.onclick=()=>{currentRisk=id; currentCase=""; riskPanel(); el("risk-tabs").children[Object.keys(names).indexOf(id)].focus({preventScroll:true});};
  }
  let headline, method, view, count;
  if (currentRisk==="gaps") {
    headline=tr(`ב־${s.hitDrafts} טיוטות מצאנו ${s.hits} שדות שבהם התנאי מתקיים משני צדי הפער אך לא בתוכו. ב־${s.isolated} מהם די בשינוי של יחידה אחת לכל צד.`,
      `${s.hitDrafts} drafts have ${s.hits} fields where the trigger switches off between two values that activate it. In ${s.isolated} fields the gap can be just one unit wide.`);
    method=tr(`בדקנו ${num(s.fields)} שדות מספריים תוך קיבוע יתר הנתונים. פער בתנאי אחד עשוי לנבוע מחריג מכוון או מהוראה משלימה. ל־6,941 טיוטות אין שדה מספרי.`,
      `Z3 varied each of ${num(s.fields)} numeric fields while holding other inputs fixed. An exception or another provision may explain a gap. The 6,941 drafts without numbers have no ordered field to test.`);
    const flags=data.risks.facts.summary;
    method+=" "+tr(
      `בדיקה נוספת שמרה על התנאי ההכרחי ושינתה בכל צעד נתון יחיד מ״לא״ ל״כן״. מתוך ${num(flags.eligible)} טיוטות עם נתוני כן או לא, ב־${num(flags.disabled)} השינוי כיבה את הכלל וב־${flags.restored} נתון נוסף החזיר אותו. כל אלה הצעות לבדיקה בלבד.`,
      `A second test kept the necessary condition true. Of ${num(flags.eligible)} drafts with yes/no inputs, ${num(flags.disabled)} could switch off when one input changed from no to yes. In ${flags.restored}, a second change could switch the trigger back on. Such exceptions can be intentional.`);
    view="riskGap"; count=s.hitDrafts;
  } else if (currentRisk==="loopholes") {
    headline=tr(`ב־${num(s.sensitive)} מתוך ${num(s.numeric)} טיוטות מספריות, פיצול ערך לשני חלקים משנה את התוצאה. לא הוכח שהדין מאפשר את הפיצול.`,
      `Splitting a value into two parts changed the trigger in ${num(s.sensitive)} of ${num(s.numeric)} numeric drafts. No example establishes permission to evade a requirement.`);
    method=tr(`הסכום הפעיל את התנאי לבדו ב־${num(s.totalOnly)} בדיקות ורק החלקים הפעילו אותו ב־${num(s.partsOnly)} בדיקות. כל השאר קבוע. בדקנו גם גיל ותאריך שאינם בהכרח ניתנים לפיצול. ל־6,941 טיוטות אין קלט מספרי.`,
      `Only the total triggered the rule in ${num(s.totalOnly)} tests. Only the parts did in ${num(s.partsOnly)}. The test holds all other facts fixed and includes ages and dates, even when splitting makes no sense. The 6,941 drafts without numbers are outside this test.`);
    view="riskSplit"; count=s.sensitive;
  } else if (currentRisk==="duties") {
    headline=tr(`ב־${num(s.rawIncompatible)} סוגיות מצאנו תוצאות שאינן מתיישבות לפני החלת קדימות והפרדת הכרעות. לאחר מכן נותרה תוצאה אפשרית בכל אחת מ־${num(s.issues)} הסוגיות שבדקנו.`,
      `In ${num(s.rawIncompatible)} issues, active conclusions could demand incompatible outcomes before priority and scope adjustments. After those adjustments each of ${num(s.issues)} decisions had a possible outcome.`);
    method=tr(`בדקנו כל הכרעה בנפרד בכל הטיוטות. ${num(s.dutyDrafts)} מהן כוללות חובה. אין בכך הוכחה שכל החובות ניתנות לביצוע יחד בזמן ובמשאבים מוגבלים. הדוגמאות מוסיפות מגבלות זמן מפורשות.`,
      `We tested each decision separately across the full corpus. ${num(s.dutyDrafts)} drafts include duties. A consistent decision does not guarantee enough time or resources to carry out every duty together. The examples add explicit time constraints.`);
    view="riskDuty"; count=s.dutyDrafts;
  } else {
    headline=tr(`${num(s.edges)} הפניות יוצרות ${s.cyclicGroups} קבוצות מעגליות ובהן ${s.cyclicRules} טיוטות. לא נמצא מעגל ב־${num(s.priorityEdges)} קשרי הקדימות.`,
      `${num(s.edges)} resolved citations contain ${s.cyclicGroups} cyclic groups involving ${s.cyclicRules} drafts. The ${num(s.priorityEdges)} modeled priority links contain no cycle.`);
    method=tr(`ב־${s.crossGroups} קבוצות יש יותר ממקור אחד. בכל קבוצה בדקנו מה קורה אם כל הפניה בנתיב מחייבת ביצוע מוקדם. זו הנחה חזקה. הפניה יכולה לציין הגדרה, בחירה או סעד. הפניות שלא פוענחו אינן נכללות.`,
      `${s.crossGroups} groups span multiple texts. For a closed path in each group we tested the assumption that every citation requires prior completion. A citation can instead define a term, offer a choice or supply a remedy. Unresolved links are outside the graph.`);
    view="riskCycle"; count=s.cyclicRules;
  }
  el("risk-summary").textContent=headline;
  el("risk-method").textContent=method;
  add(links,"a",tr("עיון ב־"+num(count)+" טיוטות ←","Inspect "+num(count)+" drafts →"),"link").href="?view="+view;
  add(links,"a",tr("לכל ארבע הבדיקות בכל טיוטה ←","Four checks for any draft →"),"link").href="?view=rules";
  if (currentRisk==="gaps" || currentRisk==="loopholes") {
    add(links,"a",tr("שינוי בנתון בודד ←","One-flag changes →"),"link").href="?view=riskFact";
    add(links,"a",tr("כיבוי והפעלה חוזרת ←","Off and back on →"),"link").href="?view=riskBack";
  }
  const examples=currentRisk==="gaps"?[...report.findings,...data.risks.facts.findings]:report.findings;
  for (const [index,f] of examples.entries()) {
    const d=add(box,"details"), id=f.proofs[0];
    const h=add(d,"summary");
    add(h,"span",tr(f.titleHe,f.title));
    add(d,"p",tr(f.reasonHe,f.reason));
    if (currentRisk==="gaps") {
      const match=data.gapReview.rows.find(r=>r.key===f.keys[0]);
      if (match) add(d,"a",tr("עיון בבדיקת הטווח ובמקורות","See interval review and sources"),"link").href="?gap="+match.proof;
    }
    for (const key of f.keys) {
      const [rev,line]=key.slice(1).split("L"), r=byId(key);
      const p=add(d,"p");
      jump(p,key);
      add(p,"span"," · ");
      add(p,"a",r.title+" §"+r.section,"link").href=linkRoot()+"sources/"+rev+".txt#L"+line;
    }
    const file=report.findings.includes(f)?report.file:data.risks.facts.file;
    add(d,"pre",file+" · "+f.proofs.join(" · "));
    add(d,"a",tr("קישור לדוגמה","Link to example"),"link").href="?risk="+id;
    d.open=currentCase?currentCase===id:index===0;
  }
}
function riskRule(row,key) {
  const r=byId(key).risks, g=r.gaps, l=r.loopholes, c=r.cycles;
  const panel=add(row,"div",undefined,"audit-path");
  add(panel,"h3",tr("ארבע בדיקות סיכון","Four risk checks"));
  const f=r.facts;
  add(panel,"strong",tr("שינוי נתוני כן או לא","Yes/no input changes"));
  if (f.switches) {
    add(panel,"p",tr("הנתונים עברו מ״לא״ ל״כן״ לפי הסדר המוצג והתנאי ההכרחי נותר בתוקף.",
      "Inputs switch from no to yes in the order shown. The necessary condition stays true."));
    add(panel,"pre",f.switches.map((n,i)=>n+" · "+(i?tr("הפעלה מחדש","back on"):tr("כיבוי","off"))).join("\n")+"\nRiskFacts.lean · "+f.proof);
    if (data.risks.facts.findings.some(x=>x.keys.includes(key))) add(panel,"a",tr("לדוגמה","View example"),"link").href="?risk="+f.proof;
  } else add(panel,"p",f.flags?tr("לא נמצא כיבוי בצעד כזה.","No such one-step exclusion."):tr("אין נתוני כן או לא.","No yes/no inputs."));
  for (const [id,name] of Object.entries(riskNames())) {
    const scan=data.risks[id];
    add(panel,"strong",name);
    for (const f of scan.findings.filter(f=>f.keys.includes(key))) {
      add(panel,"span"," · ");
      add(panel,"a",tr(f.titleHe,f.title),"link").href="?risk="+f.proofs[0];
    }
    if (id==="gaps" || id==="loopholes") {
      const isGap=id==="gaps", hits=isGap?g.hits:l.witnesses;
      if (!g.tested) add(panel,"p",tr("אין שדה מספרי לבדיקה.","No numeric field to test."));
      else if (!hits.length) add(panel,"p",tr("לא נמצא מקרה בשדות שנבדקו.","No witness in the tested fields."));
      else {
        add(panel,"p",isGap?tr("פעיל, לא פעיל, פעיל. יתר השדות קבועים.","On, off, on. All other fields are fixed."):
          tr("פיצול חשבוני בלבד. יחידת החישוב נקבעת לפי הדין.","Arithmetic split only. The legal unit requires separate review."));
        for (const w of hits) {
          const test=isGap?w.values.join(" → "):w.parts.join(" + ")+" = "+(w.parts[0]+w.parts[1])+
            (w.totalFires?tr(" · רק הסכום"," · total only"):tr(" · רק החלקים"," · parts only"));
          if (isGap) add(panel,"a",tr("בדיקת הטווח והמקורות","Interval review and sources"),"link").href="?gap="+w.proof;
          add(panel,"pre",w.field+" · "+test+"\n"+scan.file+" · "+w.proof);
        }
      }
    } else if (id==="cycles") {
      if (c.loop) {
        add(panel,"p",tr("הפניות מעגליות בקבוצה של "+c.size+" טיוטות. אין בכך הוכחה לתלות מעגלית.","Citation loop in a group of "+c.size+" drafts. A loop does not prove a legal dependency."));
        add(panel,"pre",c.walk.join(" → ")+"\n"+scan.file+" · citationCycle"+c.loop+" · citationOrder"+c.loop+" · citationOpen"+c.loop);
      } else add(panel,"p",tr("אין מעגל בהפניות שפוענחו.","No cycle in the resolved references."));
    } else {
      add(panel,"p",tr("לכל הכרעה בנפרד יש ערך אפשרי. מספר החובות במודל הוא "+r.duties.duties+".",
        "Each decision separately admits a value. Modeled duties in this draft · "+r.duties.duties));
      add(panel,"pre",scan.file+" · "+r.duties.proofs.join(" · "));
    }
  }
}

function interactions(row,key) {
  if (byId(key).risks) riskRule(row,key);
  const r = byId(key);
  add(row,"a",tr("קישור לכלל","Link to rule"),"link").href = "?rule=" + key;
  for (const o of data.overlaps.rows.filter(o=>o.keys.includes(key))) {
    add(row,"br");
    add(row,"a",tr("בדיקת חפיפה מס׳ ","Review overlap #")+o.proof,"link").href="?overlap="+o.proof;
  }
  if (r.opponents?.length) {
    add(row,"h3",tr("בדיקה נוספת של טיוטות ללא כלל מנוגד","Second search for unmatched drafts"));
    add(row,"p",tr("קישורי הקלט הם השערות. כל ספרה מציינת אם התנאי מתקיים, לפי סדר הכללים המוצג.",
      "Input matches are hypotheses. Each digit shows whether a trigger fires, in the displayed rule order."));
    for (const c of r.opponents) {
      const panel=add(row,"div",undefined,"audit-path");
      add(panel,"small",c.selected ? tr("נבחר להשוואה","Selected comparison") : tr("הפניה בין מקורות","Cross-text reference"));
      jump(panel,c.peer);
      add(panel,"p",byId(c.peer).effect).dir="auto";
      for (const ref of c.citations) {
        const a=add(panel,"a",ref.citation,"link");
        a.dir="auto";
        a.href=linkRoot()+"sources/"+ref.source.slice(1).split("L")[0]+".txt#L"+ref.line;
        add(panel,"br");
      }
      if (c.signals.length) add(panel,"small",tr("מילים משותפות · ","Shared terms · ")+c.signals.join(" · ")).dir="auto";
      const order = c.first ? [key,c.peer] : [c.peer,key];
      add(panel,"p",c.links.length ? tr("מצבים אפשריים עם הקישור המוצע","Possible states with the proposed matches") :
        tr("מצבים אפשריים בקלטים בלתי תלויים","Possible states with independent inputs"));
      add(panel,"pre",[order.join(" · "),...c.links.map(([a,b])=>a+" = "+b),c.possible.join(" · "),
        "OpponentSearch.lean · pair"+c.proof+"_11"].join("\n"));
      if (c.released.length) {
        add(panel,"p",tr("מצבים נוספים אחרי הסרת הקישור","Additional states after removing the matches"));
        add(panel,"pre",c.released.map(state=>"pairIndependent"+c.proof+"_"+state).join("\n"));
      }
    }
  }
  const labels = {
    same:tr("באותו מקור","Same source"), cross:tr("במקור אחר","Different source"),
    followup:tr("בדיקה נוספת","Follow-up"), control:tr("ביקורת","Control"),
    opposite:tr("סוגי תוצאה מנוגדים","Opposing modes"), adjacent:tr("סעיף סמוך","Adjacent section")
  };
  add(row,"h3",tr("השוואות מוצעות לבדיקה","Suggested comparisons for review"));
  add(row,"p",tr("דמיון בנוסח אינו יוצר קדימות. הקישור בין הקלטים הוא הנחה לבדיקה בלבד.",
    "Similarity cannot establish priority. Matching inputs are hypotheses for this test only."));
  for (const id of new Set(r.comparisons.map(c => c.proof))) {
    const records = r.comparisons.filter(c => c.proof === id);
    const c = records[0], panel = add(row,"div",undefined,"audit-path");
    add(panel,"small",records.map(q => labels[q.kind]).join(" · "));
    jump(panel,c.peer);
    add(panel,"p",byId(c.peer).effect).dir = "auto";
    if (c.terms.length) add(panel,"small",tr("מילים משותפות · ","Shared terms · ")+c.terms.join(" · ")).dir="auto";
    add(panel,"p",!c.links.length ? tr("הקלטים נפרדים. חפיפה אפשרית מעצם ההנחה.","Inputs are independent. Overlap follows by construction.")
      : c.possible.includes("11") ? tr("התנאים יכולים להתקיים יחד בקישור המוצע.","Both triggers can fire with the proposed links.")
      : tr("בהנחת הקישור התנאים אינם מתקיימים יחד.","The proposed links exclude joint activation."));
    const order = [key,c.peer].sort().join(" · ");
    add(panel,"pre",order+"\n"+c.links.map(([a,b])=>a+" = "+b+"\n").join("")+"Candidates.lean · pair"+id+"_11");
  }
  const refs = [...new Set(Object.values(r.references).flat())];
  if (refs.length) {
    add(row,"h3",tr("הפניות בטקסט או בהנחות","References in text or scope notes"));
    for (const k of refs) jump(row,k);
  }
  for (const q of data.bridges.filter(q => q.keys.includes(key))) {
    const box = add(row,"div",undefined,"audit-path");
    add(box,"h3",tr("השוואה עם קישור מפורש","Explicit fact mapping"));
    jump(box,q.keys.find(k=>k!==key));
    add(box,"p",q.bridge.scope).dir = "auto";
    for (const control of q.controls || []) {
      add(box,"small",control.bridge.scope+" · "+control.proof+"_both").dir="auto";
    }
    add(box,"pre",q.keys.join(" · ")+"\n"+q.bridge.equal.map(p=>p.join(" = ")).concat(q.bridge.conditions).join("\n")+
      "\n"+q.classification.replaceAll("_"," ")+"\nReferences.lean · "+q.proof);
  }
}
function legalReview(parent, review) {
  const panel=add(parent,"div",undefined,"audit-review");
  add(panel,"h3",tr("בדיקת המשך לפי הדין","Legal follow-up"));
  add(panel,"p",tr(review.he,review.en));
  add(panel,"p",tr(review.limitsHe,review.limitsEn));
  add(panel,"h3",tr("חקיקה, תקנות ופסיקה","Legislation, regulations and judgments"));
  const sources=add(panel,"ul");
  for (const [he,en,url] of review.sources) add(add(sources,"li"),"a",tr(he,en),"link").href=url;
  add(panel,"pre","PairReview.lean · "+review.proofs.join(" · "));
}

function followupReport(review, titles, practice, record) {
  const {counts}=record;
  const cases={...review.cases,...practice.cases,...record.cases};
  const theorems=review.theorems+practice.theorems+record.theorems;
  const headings={
    lift:tr("הפרש של 250 ס״מ בדיוק בדרך נגישה","An accessible route with exactly 250 cm of rise"),
    rail:tr("הרכבת המקומית בימים 31–45","Local rail charges on days 31–45"),
    fee:tr("בקשה לפי תקנה 3(5) בבית הדין לשכירות","A regulation 3(5) application in the rental tribunal")
  };
  el("deep-counts").textContent=tr(
    `שאלות שנבדקו שוב: ${Object.keys(cases).length} · הכרעה בתנאים שצוינו: ${counts.resolved||0} · נותרו פתוחות: ${counts.open||0} · משפטים בבדיקות ההמשך: ${theorems}`,
    `${Object.keys(cases).length} questions revisited · ${counts.resolved||0} resolved within scope · ${counts.open||0} still open · ${theorems} Lean theorems across all follow-ups`);
  const box=clear("deep-list");
  for (const r of Object.values(cases)) {
    const article=add(box,"article");
    const status=add(article,"strong",titles[r.decision],r.decision==="open"?"open":"blocked");
    status.dataset.decision=r.decision;
    add(article,"h3",headings[r.topic]);
    add(article,"p",tr(r.summaryHe,r.summary));
    if (r.comparison) {
      const detail=add(article,"p",undefined,"audit-insight");
      add(detail,"strong",tr(r.comparison.titleHe,r.comparison.title));
      add(detail,"span"," · "+tr(r.comparison.findingHe,r.comparison.finding));
    }
    add(article,"a",tr("לנימוקים, למקורות ולהוכחות ←","Reasoning, sources and proofs →"),"link").href="?gap="+r.proof;
  }
}
function practiceDetail(panel, record) {
  const current=add(panel,"div",undefined,"audit-practice");
  add(current,"h3",tr("רישוי ואכיפה בפועל","Permitting and enforcement practice"));
  add(current,"strong",tr(record.summaryHe,record.summary));
  add(current,"p",record.reason).dir="auto";
  add(current,"h3",tr("מה נשאר פתוח","What remains open"));
  add(current,"p",record.limits).dir="auto";
  const comparison=record.comparison;
  add(current,"h3",tr(comparison.titleHe,comparison.title));
  add(current,"p",comparison.reason).dir="auto";
  add(current,"pre","PracticeReview.lean · "+[...record.checks,...comparison.checks].join(" · "));
  const details=add(current,"details");
  const sources=record.sources.concat(comparison.sources);
  add(details,"summary",tr("מקורות לבדיקת האכיפה","Enforcement review sources")+" · "+sources.length);
  const list=add(details,"ul");
  for (const source of sources) {
    const li=add(list,"li");
    li.dir="auto";
    add(li,"a",source.title,"link").href=source.url;
    add(li,"small",source.kind+" · "+source.note).dir="auto";
  }
}
function eventTimeline(box,events,offsets) {
  const timeline=add(box,"ol",undefined,"audit-events");
  events.forEach(([date,en,he],i)=>{
    const row=add(timeline,"li");
    const time=add(row,"time",date);
    time.dateTime=date;
    time.dir="ltr";
    add(row,"span",tr(he,en));
    add(row,"small",tr("יום ","Day ")+offsets[i]);
  });
}
function recordDetail(panel, entry) {
  const box=add(panel,"div",undefined,"audit-record");
  add(box,"h3",tr("פסיקה והחלטות אכיפה","Judgments and enforcement decisions"));
  add(box,"strong",tr(entry.summaryHe,entry.summary));
  add(box,"p",entry.reason).dir="auto";
  add(box,"h3",tr("מה הראיות אינן מכריעות","What the evidence leaves open"));
  add(box,"p",entry.limits).dir="auto";
  const c=entry.comparison;
  if (c.appeal36) {
    add(box,"h3",tr("ערר 36 · הספירה מתחילה בהגשת ההשגה","Appeal 36 · days since the objection"));
    const origin=Date.parse(c.appeal36[0][0]);
    eventTimeline(box,c.appeal36,c.appeal36.map(([day])=>(Date.parse(day)-origin)/86400000));
    add(box,"p",tr("יום מסירת הדרישה אינו מופיע בהחלטה. ימי ההמתנה לביצוע נמנים ממסירת הדרישה.",
      "The decision omits the demand service date. The civil waiting period runs from that separate date."));
  }
  add(box,"h3",tr(c.titleHe,c.title));
  eventTimeline(box,c.events,c.offsets);
  add(box,"p",tr(c.findingHe,c.finding));
  add(box,"h3",tr("בדיקה מותנית לגבי מידע חסר","Conditional test for missing facts"));
  add(box,"p",c.test).dir="auto";
  add(box,"pre","RecordReview.lean · "+[...entry.checks,...c.checks].join(" · "));
  const sources=entry.sources.concat(c.sources);
  const refs=add(box,"details");
  add(refs,"summary",tr("החלטות, מסמכים והפניות","Decisions, records and citations")+" · "+sources.length);
  const ul=add(refs,"ul");
  for (const s of sources) {
    const li=add(ul,"li");
    li.dir="auto";
    add(li,"a",s.title,"link").href=s.url;
    add(li,"small",s.kind+" · "+s.note).dir="auto";
  }
}

function followupDetail(box, entry, practice, record) {
  const panel=add(box,"div",undefined,"audit-followup");
  if (record) recordDetail(panel,record);
  if (practice) practiceDetail(panel,practice);
  add(panel,"h3",practice?tr("ממצאי הבדיקה הקודמת","Earlier review"):tr("ממצאי בדיקת ההמשך","Follow-up findings"));
  add(panel,"strong",tr(entry.summaryHe,entry.summary));
  add(panel,"p",entry.reason).dir="auto";
  add(panel,"h3",tr("גבולות המסקנה","Limits of the finding"));
  add(panel,"p",entry.limits).dir="auto";
  const refs=add(panel,"ul");
  for (const s of entry.sources) {
    const li=add(refs,"li");
    li.dir="auto";
    add(li,"a",s.title,"link").href=s.url;
    add(li,"small",s.kind+" · "+s.note).dir="auto";
  }
  add(panel,"pre","DeepReview.lean · "+entry.checks.join(" · "));
  add(panel,"a",tr("לכל שלוש הבדיקות","All three follow-ups"),"link").href="#audit-followups";
  add(box,"h3",tr("הבדיקה המקורית לפני הבירור הנוסף","Original assessment before follow-up"));
}

function gapReview() {
  const v=data.gapReview, q=el("gap-query"), select=clear("gap-filter"), c=v.record.counts;
  const prior=r=>v.followup.cases[r.proof];
  const practice=r=>v.practice.cases[r.proof];
  const record=r=>v.record.cases[r.proof];
  const latest=r=>record(r)||practice(r)||prior(r);
  const outcome=r=>latest(r)?.decision||r.decision;
  const titles={
    all:tr("כל התוצאות","All results"), single:tr("יחידה אחת","Single unit"), wide:tr("טווח רחב","Wider interval"),
    boundary:tr("גבול מפורש","Defined boundary"), scope:tr("תחולה או קלט","Scope or input"),
    model:tr("דיוק המודל","Model refinement"), resolved:tr("הוכרע בתחום שנבדק","Resolved within scope"), open:tr("שאלה פתוחה","Open question")
  };
  followupReport(v.followup,titles,v.practice,v.record);
  const counts={resolved:0,open:0,...c,all:v.rows.length,single:v.single,wide:v.rows.length-v.single};
  el("gap-stats").textContent=tr(
    `בדקנו תחילה ${v.single} פערים של יחידה אחת ואחר כך ${counts.wide} טווחים רחבים יותר. ב־${c.boundary} מצאנו גבול מוגדר וב־${c.scope} שאלה של קלט או תחולה. ב־${c.model} בדקנו דיוק של המודל בהנחות נוספות. ${v.controls} משפטים נוספים מכסים ${v.supplemental} מקרים.`,
    `We checked ${v.single} single-unit gaps first, then ${counts.wide} wider intervals. We found ${c.boundary} defined boundaries and ${c.scope} input or scope issues. In ${c.model} cases we tested narrower models under additional assumptions. ${v.controls} extra theorems cover ${v.supplemental} cases.`);
  const reviews=r=>[prior(r),practice(r),record(r)].filter(Boolean);
  const sources=r=>r.sources.concat(reviews(r).flatMap(x=>x.sources.concat(x.comparison?.sources||[])));
  const cited=kind=>v.rows.filter(r=>sources(r).some(s=>s.kind===kind)).length;
  el("gap-coverage").textContent=tr(
    `ב־${cited("case")} בדיקות יש הפניה לפסיקה, ב־${cited("history")} להיסטוריה חקיקתית וב־${cited("regulation")} לתקנות. הקבוצות חופפות.`,
    `Of these reviews, ${cited("case")} cite case law, ${cited("history")} cite legislative history and ${cited("regulation")} cite regulations. The groups overlap.`);
  for (const [id,title] of Object.entries(titles)) add(select,"option",title+" · "+counts[id]).value=id;
  let limit=12;
  function show() {
    const box=clear("gap-list"), term=q.value.trim().toLowerCase(), choice=select.value;
    const found=v.rows.filter(r=>{
      if (choice!=="all" && choice!==outcome(r) && choice!==(r.bounds[1]-r.bounds[0]===2?"single":"wide")) return false;
      return !term || [r.proof,r.reason,r.field,r.key,byId(r.key).title,...r.checks,
        ...sources(r).flatMap(s=>[s.title,s.note,s.kind]),
        ...reviews(r).flatMap(x=>[x.summary,x.summaryHe,x.reason,x.limits,...x.checks]),
        ...(practice(r)?[practice(r).comparison.reason,...practice(r).comparison.checks]:[]),
        ...(record(r)?[record(r).comparison.title,record(r).comparison.titleHe,record(r).comparison.finding,
          record(r).comparison.findingHe,record(r).comparison.test,...record(r).comparison.events.flat(),...(record(r).comparison.appeal36||[]).flat(),...record(r).comparison.checks]:[])]
        .some(x=>x.toLowerCase().includes(term));
    });
    el("gap-count").textContent=Math.min(limit,found.length)+tr(" מתוך "," of ")+found.length;
    el("gap-more").hidden=found.length<=limit;
    for (const r of found.slice(0,limit)) {
      const [a,b]=r.bounds, rule=byId(r.key), d=add(box,"details"), head=add(d,"summary");
      d.open=term===r.proof.toLowerCase();
      const label=add(head,"span",rule.title+" §"+rule.section);
      add(label,"small",r.field+" · "+titles[outcome(r)],outcome(r)==="open"?"open":"").dir="auto";
      if (prior(r)) followupDetail(d,prior(r),practice(r),record(r));
      add(d,"p",r.reason).dir="auto";
      const interval=b-a===2?String(a+1):[a+1,b-1].join(" … ");
      add(d,"pre",r.field+" · "+tr("דוגמה מקורית","Original sample")+"  "+r.values.join(" → ")+"\n"+
        tr("פעיל","On")+"  "+a+"    "+tr("לא פעיל","Off")+"  "+interval+"    "+tr("פעיל","On")+"  "+b);
      const inputs=add(d,"details");
      add(inputs,"summary",tr("יתר הנתונים הקבועים","Other inputs held fixed"));
      add(inputs,"pre",JSON.stringify(r.inputs,null,2));
      const refs=add(d,"ul");
      for (const s of r.sources) {
        const li=add(refs,"li");
        li.dir="auto";
        add(li,"a",s.title,"link").href=s.url;
        add(li,"small",s.kind+" · "+s.note).dir="auto";
      }
      add(d,"pre","GapReview.lean · "+[r.band,...r.checks].join(" · "));
      const [rev,line]=r.key.slice(1).split("L");
      jump(d,r.key);
      add(d,"span"," · ");
      add(d,"a",tr("נוסח המקור","Source text"),"link").href=linkRoot()+"sources/"+rev+".txt#L"+line;
      add(d,"span"," · ");
      add(d,"a",tr("קישור לבדיקה","Link to review"),"link").href="?gap="+r.proof;
    }
  }
  q.oninput=select.onchange=()=>{limit=12; show();};
  el("gap-more").onclick=()=>{limit+=24; show();};
  el("gap-reset").onclick=()=>{select.value="all"; q.value=""; q.oninput();};
  show();
}

function overlaps() {
  const v=data.overlaps, c=v.counts, query=el("overlap-query"), filter=el("overlap-filter");
  const names={
    all:tr("כל ההכרעות","All decisions"),priority:tr("קדימות","Priority"),
    exclusive:tr("תנאים סותרים","Exclusive conditions"),cumulative:tr("הוראות משלימות","Complementary rules"),
    distinct:tr("שאלות שונות","Different questions"),unresolved:tr("לבדיקה נוספת","Unresolved"),
    scenario:tr("בדיקת תרחיש נוספת","Additional scenario"),same:tr("אותו מקור","Same source"),
    cross:tr("בין מקורות","Across sources"),different:tr("ערכים שונים אפשריים","Different values possible"),
    forced:tr("שוויון מתחייב","Equal values forced")
  };
  el("overlap-report").textContent=tr(
    `בדקנו 671 זוגות שבהם שני התנאים התקיימו יחד. ב־${c.distinct} מדובר בשאלות שונות וב־${c.cumulative} ההוראות משלימות זו את זו. במקרה אחד מיפינו פטור מצומצם. לא נותרה סתירה פתוחה בהשוואות שבמודל.`,
    `We reviewed 671 pairs where both triggers could fire. ${c.distinct} concern different questions and ${c.cumulative} have complementary effects. One narrow exemption qualified a deadline. No conflict remains open in the modeled comparisons.`);
  const forcedDistinct=v.rows.filter(r=>!r.different && r.decision==="distinct").length;
  el("overlap-controls").textContent=tr(
    `ב־${v.different} זוגות שני התנאים עדיין מתקיימים כשערכי קלט שהשוונו שונים זה מזה. ב־${v.rows.length-v.different} הנותרים נדרש שוויון. גם מתוכם, ${forcedDistinct} עוסקים בשאלות שונות. לכל זוג יש בדיקת Z3 והוכחה ב־Lean. ב־${v.scenarios} זוגות בדקנו גם תרחישים מפורטים. הנימוקים באנגלית.`,
    `In ${v.different} pairs, both triggers can still fire when at least one matched value differs. The remaining ${v.rows.length-v.different} require equality. Even then, ${forcedDistinct} of those pairs address different questions. Every pair has a Z3 check and a Lean proof. We also tested detailed scenarios for ${v.scenarios} pairs. The legal classifications are provisional.`);
  const matches=(r,f)=>!f || f==="all" || r.decision===f || (f==="scenario" && r.checks.length) ||
    (r.same?"same":"cross")===f || (r.different?"different":"forced")===f;
  const prior=filter.value;
  filter.replaceChildren();
  for (const [f,name] of Object.entries(names)) {
    const n=v.rows.filter(r=>matches(r,f)).length;
    if (n) add(filter,"option",name+" ("+n+")").value=f;
  }
  filter.value=prior || "all";
  let limit=12;
  function show() {
    const box=clear("overlap-list"), term=query.value.trim().toLowerCase();
    const found=v.rows.filter(r=>{
      if (!matches(r,filter.value)) return false;
      if (/^#?\d+$/.test(term)) return String(r.proof)===term.replace("#","");
      return !term || [r.reason,...r.keys,...r.checks,...r.links.flat(),...r.keys.map(k=>byId(k).title)]
        .join(" ").toLowerCase().includes(term);
    });
    el("overlap-count").textContent=Math.min(limit,found.length)+tr(" מתוך "," of ")+found.length;
    el("overlap-more").hidden=found.length<=limit;
    for (const r of found.slice(0,limit)) {
      const d=add(box,"details"), s=add(d,"summary"), i=r.proof;
      const [a,b]=r.keys.map(byId);
      add(s,"small","#"+i).dir="ltr";
      add(s,"span",a.title+" §"+a.section+" · "+(a.title===b.title?"":b.title+" ")+"§"+b.section).dir="auto";
      add(s,"strong",names[r.decision],r.decision==="priority"?"blocked":"");
      add(d,"p",r.reason).dir="auto";
      if (r.pair!==undefined) add(d,"button",tr("לתנאי הקדימות ולבדיקת הביקורת","Priority conditions and control"),"link")
        .onclick=()=>focusPair(data.pairs[r.pair]);
      for (const k of r.keys) {
        const [rev,line]=k.slice(1).split("L");
        jump(d,k);
        add(d,"span"," · ");
        add(d,"a",tr("נוסח המקור","Source text"),"link").href=linkRoot()+"sources/"+rev+".txt#L"+line;
        add(d,"p",byId(k).effect).dir="auto";
      }
      add(d,"small",tr("שוויון מוצע בין קלטים","Proposed input matches"));
      add(d,"pre",r.links.map(x=>x.join(" = ")).join("\n"));
      add(d,"p",r.different?tr("שני התנאים אפשריים גם כשערך אחד לפחות שונה.","Both triggers can fire with at least one unequal match."):
        tr("אם שני התנאים מתקיימים, כל הערכים שהושוו שווים.","Joint activation forces all the matched values to agree."));
      add(d,"small",tr("תוצאות שאינן תואמות רק אם מאלצים הכרעה משותפת","Modes that conflict if forced onto a single decision"));
      add(d,"p",r.opposing.map(([a,b])=>modes()[a]+" / "+modes()[b]).join(" · "));
      add(d,"pre","OpponentSearch.lean · pair"+i+"_11\nOverlapReview.lean · "+
        [(r.different?"different":"forced")+i,...r.outcomes.map(o=>o.proof),...r.checks].join(" · "));
      add(d,"a",tr("קישור לבדיקה","Link to review"),"link").href="?overlap="+i;
      d.open=found.length===1;
    }
  }
  query.oninput=filter.onchange=()=>{limit=12; show();};
  el("overlap-more").onclick=()=>{limit+=24; show();};
  el("overlap-reset").onclick=()=>{filter.value="all"; query.value=""; query.oninput();};
  show();
}

function leads() {
  const v=data.investigation, query=el("lead-query"), choice=el("lead-filter");
  el("lead-report").textContent=tr(
    `התחלנו ב־44 טיוטות שהופיעו ב־27 זוגות עם הפניות. מתוך כלל הזוגות מצאנו ${v.results.blocked} שבהם חריג גובר על הכלל ו־${v.results.exclusive} שבהם תנאי התחולה מונעים חפיפה. בבדיקה קודמת זו הוספנו מיפוי ל־${v.additional} טיוטות.`,
    `We started with 44 drafts in 27 citation-linked pairs. Across all leads, ${v.results.blocked} pairs needed a priority and ${v.results.exclusive} had mutually exclusive conditions. That earlier review mapped opponents for ${v.additional} more drafts.`);
  el("lead-method").textContent=tr(
    `בדקנו לעומק ${num(v.depths.close)} זוגות וסיננו עוד ${num(v.depths.screen)}. בכל זוג הסרנו את השוויון המשוער בין הקלטים. ב־${num(v.different)} זוגות שני התנאים עדיין יכולים להתקיים עם ערכים שונים. בשאר הזוגות ערכים זהים אינם מוכיחים שמדובר באותו אירוע. הבדיקה אינה שוללת סתירות מחוץ למודל.`,
    `We examined ${num(v.depths.close)} pairs closely and screened ${num(v.depths.screen)} others. We removed the proposed input equalities in every pair. In ${num(v.different)}, both triggers can still fire with different values. In the rest, equal values alone cannot establish a shared event. Conflicts outside the model remain possible.`);
  const names={
    all:tr("כל הזוגות","All checks"),cited:tr("עם הפניה","Citation leads"),
    same:tr("אותו מקור ללא הפניה","Same source, no citation"),cross:tr("מקורות שונים","Different sources"),
    legal:tr("בדיקת המשך לפי הדין","Legal follow-up"),timing:tr("אין תקופת תחולה","No effective period"),
    priority:tr("קדימות","Priority"),guard:tr("תנאים סותרים","Exclusive conditions"),
    separate:labels().separate,scope:tr("נדרש בירור תחולה","Scope to check"),
    unresolved:tr("נדרש בירור נוסף","Unresolved lead"),close:tr("בדיקה מעמיקה","Close review"),
    screen:tr("סינון ראשוני","Screening"),release:tr("גרירה תלויה בהשוואה","Link-dependent implication")
  };
  const counts={all:v.rows.length,legal:v.rows.filter(r=>r.legalReview).length,...v.buckets,...v.depths,...v.verdicts,release:v.releases};
  const prior=choice.value;
  choice.replaceChildren();
  for (const [k,label] of Object.entries(names)) {
    if (counts[k]) add(choice,"option",label+" ("+num(counts[k])+")").value=k;
  }
  choice.value=prior || "all";
  let shown=15;
  function display(openId) {
    const box=clear("lead-list"), term=query.value.trim().toLowerCase(), k=choice.value;
    const matches=v.rows.filter(r=>{
      if (!["all",r.depth,r.bucket,r.decision,r.legalReview && "legal"].includes(k) && !(k==="release" && r.release.length)) return false;
      if (!term) return true;
      if (/^#\d+$/.test(term)) return term==="#"+r.proof;
      return [r.proof,r.reason,r.atom,...r.links.flat(),...r.keys,...r.keys.flatMap(id=>{
        const a=byId(id);
        return [a.title,a.section,a.effect];
      })].join(" ").toLowerCase().includes(term);
    });
    el("lead-count").textContent=tr("מספר הזוגות","Matching pairs")+" · "+num(matches.length);
    el("lead-more").hidden=matches.length<=shown;
    for (const r of matches.slice(0,shown)) {
      const d=add(box,"details"), s=add(d,"summary"), i=r.proof;
      const [a,b]=r.keys.map(byId);
      add(s,"small","#"+i).dir="ltr";
      add(s,"span",a.title+" §"+a.section+" · "+(a.title===b.title?"":b.title+" ")+"§"+b.section).dir="auto";
      add(s,"strong",names[r.decision],r.decision==="priority"?"blocked":"");
      add(d,"small",names[r.bucket]+" · "+names[r.depth]);
      if (r.legalReview) legalReview(d,r.legalReview);
      else add(d,"p",r.reason).dir="auto";
      const nav=add(d,"div",undefined,"audit-shortcuts");
      add(nav,"a",tr("קישור לבדיקה","Link to check"),"link").href="?lead="+i;
      const later = data.unmatched.pairs.map(id=>data.pairs[id]).find(p=>p.keys.every(key=>r.keys.includes(key)));
      if (later) add(nav,"button",tr("תנאי התחולה שנבדקו בהמשך","Scope conditions tested in the second search"),"link").onclick=()=>focusPair(later);
      if (r.atom) add(nav,"button",tr("תנאים והוכחת ההכרעה","Conditions and proof"),"link").onclick=()=>focusPair(data.pairs[r.pair]);
      for (const key of r.keys) {
        jump(d,key);
        const [revision,line]=key.slice(1).split("L");
        add(d,"span"," · ");
        add(d,"a",tr("נוסח המקור","Source text"),"link").href=linkRoot()+"sources/"+revision+".txt#L"+line;
        add(d,"p",byId(key).effect).dir="auto";
      }
      if (r.legalReview) add(d,"p",tr("הבדיקה המקורית להלן אינה כוללת את מגבלות התחולה שנוספו.","The original screen below omits the follow-up conditions."));
      add(d,"h3",tr("התאמות מוצעות בין קלטים","Proposed input matches"));
      add(d,"pre",r.links.map(l=>l.join(" = ")).join("\n"));
      add(d,"p",r.different?tr("תיתכן חפיפה גם בערכים שונים.","Overlap remains possible with unequal values."):
        tr("בכל חפיפה הערכים המוצעים שווים.","In every overlap the proposed values agree."));
      const facts=add(d,"details");
      add(facts,"summary",tr("דוגמה עם קלטים שווים","Witness with matched inputs"));
      witness(facts,r.sharedWitness);
      if (r.independentWitness) {
        const changed=add(d,"details");
        add(changed,"summary",tr("דוגמה עם ערכים שונים","Witness with unequal inputs"));
        witness(changed,r.independentWitness);
      }
      for (const state of r.release) {
        add(d,"h3",tr("לאחר הסרת ההשוואה, רק הכלל השני חל","After removing the match, only the second rule fires"));
        witness(d,r.counterexamples[state]);
      }
      if (i===6061) add(d,"pre","PairReview.lean · wageExample6061 · wageScope6061");
      if (i===30325) add(d,"pre","PairReview.lean · creditScope30325");
      add(d,"pre","history/Candidates.lean · pair"+i+"_{11,10,01,00}\nPairReview.lean · modes"+i+" · "+(r.different?"different":"equal")+i+
        r.release.map(x=>" · release"+x+"_"+i).join("")+(i===19538?"\nConsequences.lean · Conversion.ownChangeOnly":""));
      if (i===19538) add(d,"a",tr("תיקון משנת 2021, סעיף 3","2021 amendment, §3"),"link").href="https://olaw.org.il/takanot/takanot-9393.pdf#page=3";
      d.open=String(i)===openId;
    }
  }
  query.oninput=choice.onchange=()=>{shown=15;display();};
  el("lead-reset").onclick=()=>{query.value="";choice.value="all";choice.onchange();};
  el("lead-more").onclick=()=>{shown+=30;display();};
  display(query.value.startsWith("#")?query.value.slice(1):null);
}

function coverage() {
  const u=data.unmatched, screen=u.screen;
  el("second-report").textContent=tr(
    `מצאנו כללים מנוגדים לעוד ${u.additional} טיוטות. ב־${u.results.blocked} השוואות חריג גובר על הכלל וב־${u.results.exclusive} תנאי התחולה מונעים חפיפה. ל־${num(u.remaining)} טיוטות לא היה כלל מנוגד בתום שלב זה.`,
    `We mapped opponents for ${u.additional} more drafts. In ${u.results.blocked} comparisons an exception overrides the general rule. In ${u.results.exclusive} the conditions prevent joint activation. ${num(u.remaining)} drafts had no modeled opponent at the end of that stage.`);
  el("second-screen").textContent=tr(
    `בדקנו ב־Z3 וב־Lean ארבעה מצבים לכל אחד מ־${num(screen.pairs)} זוגות, מהם ${num(screen.citations)} עם הפניות בין מקורות. ב־${num(screen.linked)} זוגות קישרנו קלטים לפי שמותיהם. הקישור מנע תחולה משותפת ב־${screen.excluded} זוגות ומנע מצב ביקורת ב־${screen.implicated} נוספים. ללא הקישור כל ${screen.releases} המצבים חזרו להיות אפשריים. ב־${screen.opposingOverlap} זוגות מקושרים עם סוגי תוצאה שעשויים להתנגש נמצאה אפשרות לחפיפה.`,
    `Z3 and Lean checked four states for each of ${num(screen.pairs)} pairs, including ${num(screen.citations)} with cross-text references. We matched inputs by name in ${num(screen.linked)} pairs. This prevented joint activation in ${screen.excluded} pairs and ruled out controls in ${screen.implicated} others. Removing the matches restored all ${screen.releases} missing states. In ${screen.opposingOverlap} linked pairs with potentially opposed outcomes both triggers could fire.`);
  const s=data.summary, c=data.candidates, r=data.references, x=data.wave, t=data.triples.summary;
  const mapped=keys=>keys.filter(k=>byId(k).priorityAssessment==="compared").length;
  el("reach").textContent=tr(
    `Lean בדקה ${num(data.discovery.examples)} דוגמאות מכל ${num(s.drafts)} הטיוטות. מתוך ${num(x.added.length)} הטיוטות החדשות, ל־${mapped(x.added)} נמצאו תוצאות מנוגדות במודל. מבין ${x.revised.length} הטיוטות שתוקנו, ל־${mapped(x.revised)} יש תוצאה מנוגדת במודל.`,
    `Lean checked ${num(data.discovery.examples)} examples across all ${num(s.drafts)} drafts. Of ${num(x.added.length)} additions, ${mapped(x.added)} have a modeled opponent. The ${x.revised.length} revisions include ${mapped(x.revised)} with a modeled opponent.`);
  el("changes").textContent=tr(
    `כל ${x.differences.narrower} התיקונים צמצמו את תנאי התחולה. בעשר טיוטות החלק אינו יכול לעלות על השלם, ובארבע מהן השלם חייב להיות חיובי. בשש טיוטות נדרשת מהותיות המידע בתשקיף. שתי טיוטות נכללות בשתי הקבוצות.`,
    `All ${x.differences.narrower} revisions narrowed the trigger. Ten now reject a part larger than the whole, including four that also require a positive total. Six require materiality for prospectus disclosures. Two drafts have both kinds of changes.`);
  const council=el("council");
  council.onchange=()=>{
    const result=el("council-result");
    result.textContent=[
      tr("במודל הישן אפס עבר את הסף. המודל החדש דורש לפחות חבר אחד במועצה.","The old trigger accepted zero. The revised trigger requires at least one council member."),
      tr("שני המודלים מחייבים ישיבה. חבר אחד מתוך שלושה מגיע בדיוק לסף.","Both models require a meeting. One of three members meets the threshold exactly."),
      tr("המודל הישן חייב ישיבה. המודל החדש דוחה את הקלט כי מספר הדורשים גדול ממספר החברים.","The old model required a meeting. The new model rejects this input because the count exceeds the council size."),
      tr("אף מודל לא מחייב ישיבה על בסיס זה. אחד מתוך שישה הוא פחות משליש.","Neither model requires a meeting on this ground. One of six is below a third.")
    ][Number(council.value)];
    add(result,"small","Revisions30.lean · council"+council.value).dir="ltr";
  };
  council.onchange();
  el("current-summary").textContent=tr(
    `מתוך ${x.pairs.length} זוגות חדשים עם תוצאות מנוגדות, ב־${x.results.blocked} חלה קדימות וב־${x.results.exclusive} התנאים כבר מונעים תחולה משותפת. ל־${num(s.drafts-s.opposed_rules)} טיוטות עוד אין תוצאה מנוגדת במודל. אין להסיק מכך שאין סתירות בדין.`,
    `Of ${x.pairs.length} new pairs with opposing outcomes, priority resolved ${x.results.blocked} and the conditions kept ${x.results.exclusive} apart. Across the corpus, ${num(s.opposed_rules)} drafts have a modeled opponent and ${num(s.drafts-s.opposed_rules)} still lack one. Other conflicts may remain undiscovered.`);
  el("ranked").textContent=tr(
    `סיווגנו ${num(data.screen.total_pairs)} זוגות לפי סוג התוצאה. בחרנו ${num(c.pairs)} זוגות ובדקנו לכל אחד את ארבעת צירופי התחולה ב־Z3 וב־Lean. ב־${num(c.opposed_joint)} זוגות הופעלו יחד תנאים עם סוגי תוצאות מנוגדים. תוצאה כזו יכולה להתייחס לפעולות או לאנשים שונים. השוואה משפטית מחייבת הגדרה של החלטה משותפת ושל העובדות המקשרות.`,
    `We classified ${num(data.screen.total_pairs)} pairs by consequence type. For ${num(c.pairs)} ranked pairs, Z3 and Lean checked all four trigger combinations. In ${num(c.opposed_joint)} pairs, opposing types could trigger together. The rules can still concern different acts or people. A conflict test requires a shared decision and explicit links between facts.`);
  el("committee-link").onclick=()=>{
    el("committee").open=true;
    el("committee").scrollIntoView({block:"center"});
  };
  const wiring=data.pairs.find(p=>p.atom==="update30.wiring_title");
  el("wiring").onclick=()=>focusPair(wiring);
  const network=el("network");
  network.onchange=()=>{
    const advanced=network.value==="advanced";
    el("title").textContent=advanced ?
      tr("שתי הטיוטות חלות. סעיף 14ז גובר במודל והתיול שייך למי שאת חצריו הוא משרת.",
         "Both rules apply. In this model §14ז gives title to the person whose premises the wiring serves.") :
      tr("התנאי לרשת מתקדמת אינו מתקיים. לפי סעיף 24 במודל, התיול שייך למתקין.",
         "The advanced network condition is absent. The model assigns title to the installer under §24.");
    add(el("title"),"small","Consequences.lean · "+(advanced?"override":"control")+wiring.id).dir="ltr";
  };
  network.onchange();
  const sanction=data.pairs.find(p=>p.atom==="update29.credit_sanction_undertaking");
  el("sanction").onclick=()=>focusPair(sanction);
  const filing=el("filing");
  filing.onchange=()=>{
    el("filing-result").textContent=filing.value==="30" ?
      tr("יום 30 · ההתחייבות והעירבון הוגשו בזמן. סעיף 85 מונע הטלת עיצום בשל אותה הפרה.",
         "Day 30 · The undertaking and surety are timely. In the model §85 blocks the sanction for this breach.") :
      tr("יום 31 · סייג זה אינו חל. סעיף 73 מאפשר הטלת עיצום בכפוף ליתר התנאים, בלי לחייב אותה.",
         "Day 31 · This exception no longer applies. Section 73 permits a sanction if the remaining requirements are met. It does not require one.");
  };
  filing.onchange();
  const box=clear("layers");
  for (const [n,title,body] of [
    [c.pairs,tr("זוגות להשוואה","Candidate pairs"),tr(
      `לכל זוג בדקנו ב־Z3 וב־Lean את כל ארבעת צירופי ההפעלה. ב־${num(c.linked)} זוגות מצאנו התאמות שמיות בין קלטים. בשאר הזוגות הקלטים נפרדים.`,
      `Z3 and Lean checked all four trigger combinations for each pair. ${num(c.linked)} pairs use proposed input matches. The rest use independent inputs. No priority follows from these matches.`)],
    [r.pairs,tr("זוגות עם הפניה","Pairs linked by references"),tr(
      `הפניות בנוסח או בהערות מקשרות ${num(r.linked)} טיוטות. ב־${r.bridged_pairs} זוגות קישרנו במפורש עובדות ומועדים כדי לבדוק חפיפה וגרירה.`,
      `Citations in the text or scope notes connect ${num(r.linked)} drafts. We explicitly mapped facts or timing in ${r.bridged_pairs} pairs to test overlap and implication.`)],
    [x.pairs.length,tr("זוגות מנוגדים חדשים","New opposing pairs"),tr(
      `ב־${x.results.exclusive} זוגות התנאים שוללים זה את זה. ב־${x.results.blocked} הקדימות מונעת התנגשות. זוג יכול להופיע גם ברשימת המועמדים או ההפניות.`,
      `In ${x.results.exclusive} pairs the conditions exclude overlap. In ${x.results.blocked} a priority prevents conflict. A pair can also appear in the candidate or reference screen.`)]
  ]) {
    const item=add(box,"article");
    add(item,"strong",num(n));
    const detail=add(item,"div");
    add(detail,"h3",title);
    add(detail,"p",body);
  }
  el("vectors").textContent=tr(
    `בדקנו את מנגנון הקדימות באופן עצמאי בכל ${num(s.vectors)} צירופי ההפעלה על פני ${num(s.opposed_issues)} סוגיות מנוגדות. חלק מהצירופים תאורטיים.`,
    `We independently checked all ${num(s.vectors)} trigger combinations across ${s.opposed_issues} opposing issues. Some combinations are hypothetical because the rules share facts.`);
  el("three").textContent=tr(
    `בדקנו ${num(t.connected)} שלשות המקושרות בשמות קלטים באותו מקור. ב־${num(t.pairwise)} כל זוג היה אפשרי. ב־${t.minimal} מהן לא ניתן להפעיל את שלושת הכללים יחד. שינינו את הנחות הקישור ובדקנו שוב כל מקרה.`,
    `Of ${num(t.connected)} connected triples in the same source, ${num(t.pairwise)} allowed every pair to fire. In ${t.minimal} of those, all three could not fire together. We retested each case after examining the input links.`);
  const timing=clear("timing");
  for (const [key,title,body] of [
    ["R3099043L1005",tr("מתי מסתיים היום האחרון?","When does the last day end?"),
     tr("ביום ה־45 ללא הארכה, אם סופרים 45 ימים שהושלמו וגם מניחים שמועד הטיעון עדיין פתוח, שני התנאים מתקיימים. אם הושלמו רק 44 ימים, אין חפיפה. ההבדל נשמר גם בהארכה.",
        "On day 45 without an extension, counting 45 completed days while argument is still possible lets both triggers fire. Counting 44 completed days during that day removes the overlap. The same distinction holds with an extension.")],
    ["R3024042L351",tr("בדיקה אחת, שני שעונים","One check, two clocks"),
     tr("בטיוטות לבדיקת המהנדס, מועד קבלת הבקשה בתוספת מספר הימים שחלפו הוא תאריך הבדיקה. תחת הנחה זו ובאותו היקף תחולה, שני הניסוחים של מגבלת 45 הימים שקולים.",
        "The engineer’s check is expressed once with calendar dates and once with elapsed days. When the check date equals intake plus elapsed days, the two 45-day tests agree within the shared scope.")]
  ]) {
    const card=add(timing,"article",undefined,"audit-paper");
    add(card,"h3",title);
    add(card,"p",body);
    const comparison=data.bridges.find(q=>q.keys.includes(key));
    const actions=add(card,"div",undefined,"audit-shortcuts");
    for (const k of comparison.keys) jump(actions,k);
    add(card,"small","References.lean · "+comparison.proof);
  }
  const trios=clear("trios");
  const notes = [
    ["ייפוי כוח מתמשך","Enduring power of attorney","כאשר מדובר באותו ייפוי כוח מתמשך, שני האישורים שוללים את התנאי הראשון גם בלי הכלל השלישי."],
    ["משטח מדרגות, מעבר וחצר","Landing, passage and yard","עומק המשטח ורוחב המעבר אינם מידות החצר. בהפרדת המידות שלושת התנאים מתקיימים יחד."],
    ["נהג חדש והסעה בשכר","New driver and paid carriage","התנאי להסעה בשכר בטיוטה מוציא רכב נוסעים פרטי. בענף המסחרי דרישת התווית מוגבלת ל־3,500 ק״ג, ואילו מסלול C1 מתחיל מעל לסף זה. הדוגמאות פורמליות בלבד."],
    ["רישיון B ונעלי ביטחון","Class B and wheel chocks","כאשר משקל הרכב זהה, די בשני תנאי המשקל כדי לשלול חפיפה."],
    ["גרור חקלאי ורכב מנועי","Agricultural trailer and motor vehicle","כאשר משקל הגרור נפרד ממשקל הרכב הגורר, שלושת התנאים יכולים לחול יחד."],
    ["אישורים בחוק החברות","Company approvals","אישור להקצאה פרטית, אישור למיזוג ואישור לאצילת סמכות מתייחסים להחלטות שונות. בהפרדת הקלטים אפשר להפעיל את שלושת התנאים יחד."],
    ...[["מינוי רואה חשבון","Auditor appointment"],["דירקטור יחיד","Single director"],["זימון דירקטוריון","Board meeting notice"]]
      .map(([he,en])=>[he,en,"לפי הגדרת חברה פרטית בסעיף 1 לחוק החברות, אותה חברה אינה ציבורית באותו מועד. בתנאי הטיוטות, די בעובדה זו ובכך שאינה חברת איגרות חוב כדי לשלול את החפיפה עם סעיף 273, גם ללא בדיקת כהונת הדירקטור החיצוני."]),
    ["כמה חברים יש במועצה ובוועדות?", "Which members are being counted?",
     "בסעיף 130 יש במועצה 21 חברים. לוועדה החקלאית בת 12 החברים יש הרכב מיוחד לפי סעיף 153(ב). סעיף 162 מתייחס כאן לוועדה אחרת שאין לה הרכב מיוחד. שניים מששת חבריה, ובהם היושב ראש, הם חברי מועצה. בהפרדת הספירות שלושת התנאים מתקיימים יחד."]
  ];
  for (const q of data.triples.conflicts) {
    const [he,en,note]=notes[q.proof], row=add(trios,"details");
    if (q.proof===9) row.id="audit-committee";
    add(row,"summary",tr(he,en));
    add(row,"p",tr(note,q.scope.reason));
    for (const k of q.keys) jump(row,k);
    add(row,"pre",`Triples.lean · excluded${q.proof} · control${q.proof}_0…2 · ${q.scope.proof}`);
  }
}

function list(keep = new Set()) {
  const needle = input.value.toLowerCase().trim();
  const x = data.expansion;
  const opposed = new Set(data.pairs.flatMap(p => p.keys));
  const scanFilters = {
    riskFact:r=>r.facts.switches, riskBack:r=>r.facts.switches?.length===2,
    riskGap:r=>r.gaps.hits.length, riskSplit:r=>r.loopholes.witnesses.length,
    riskDuty:r=>r.duties.duties, riskCycle:r=>r.cycles.loop
  };
  const scan=scanFilters[filter.value];
  const rules = scan ? Object.keys(data.rules).filter(k=>byId(k).risks && scan(byId(k).risks)) : {rules:Object.keys(data.rules),
                 investigated:Object.keys(data.rules).filter(k=>data.rules[k].opponents?.some(c=>c.selected)),
                 added:data.wave.added, revised:data.wave.revised,
                 cohort:Object.keys(data.rules).filter(k=>data.rules[k].followup),
                 linked:[...new Set(data.bridges.flatMap(p => p.keys))].sort(),
                 unmapped:Object.keys(data.rules).filter(k => !opposed.has(k)), newRules:data.update.rules, expandedRules:x.rules,
                 batchRules:x.batch.added, repairs:x.batch.repairs}[filter.value];
  const batch = new Set(x.batch.added);
  const items = rules || data.pairs.filter(p => {
    if (filter.value === "second") return data.unmatched.pairs.includes(p.id);
    if (filter.value === "wave") return data.wave.pairs.includes(p.id);
    if (filter.value === "followup") return data.followup.pairs.includes(p.id);
    if (filter.value === "extended") return data.extension.pairs.includes(p.id);
    if (filter.value === "expansion") return x.pairs.includes(p.id);
    if (filter.value === "batchPairs") return p.keys.some(k => batch.has(k));
    if (filter.value === "scoped") return !!p.firstWitness;
    if (filter.value === "reviewed") return !!p.review;
    if (filter.value === "newPairs") return data.update.pairs.includes(p.id);
    if (filter.value === "cross") return p.keys[0].split("L")[0] !== p.keys[1].split("L")[0];
    return filter.value === "pairs" || filter.value === p.verdict;
  });
  const names = topics();
  for (const pair of data.pairs) {
    if (names[pair.atom]) continue;
    const [a,b] = pair.keys.map(byId);
    const english = pair.atom.replace(/^(update30|update29|zjoin|xlaw|xplan|ydeep|zwave|zsame|zfocus|zcross|zlegal|zzalpha|zzbeta|zzgamma|zzdelta|zzza|zzzb|zzzc)\./, "").replace(/[._]/g," ");
    const hebrew = a.title + " §" + a.section + " · " + (a.title === b.title ? "" : b.title + " ") + "§" + b.section;
    names[pair.atom] = tr(hebrew, english.charAt(0).toUpperCase() + english.slice(1));
  }
  const hits = items.filter(item => {
    if (!needle) return true;
    const keys = rules ? [item] : item.keys;
    const parts = rules ? [] : [names[item.atom],pairLink(item).reason,data.bindings[item.atom].reason,JSON.stringify(item.review)];
    for (const k of keys) {
      const r = byId(k);
      parts.push(k,r.title,r.section,r.effect,r.when,r.conclusions.flat().join(" "));
    }
    return parts.join(" ").toLowerCase().includes(needle);
  });
  const box = clear("list");
  box.hidden = hits.length === 0;
  el("more").hidden = hits.length <= limit;
  el("count").textContent = num(Math.min(limit,hits.length)) + tr(" מתוך "," of ") + num(hits.length);
  for (const item of hits.slice(0,limit)) {
    const row = add(box,"details");
    row.id = rules ? item : "pair-" + item.id;
    const summary = add(row,"summary");
    const title = rules ? byId(item).title : tr(names[item.atom],item.review?.title || names[item.atom]) || item.atom.replace(/[._]/g," ");
    const name = add(summary,"span",title);
    name.dir = "auto";
    add(name,"small",rules ? item : item.keys.join("  ·  ")).dir = "ltr";
    if (!rules) add(summary,"small",labels()[item.verdict],item.verdict);
    const expand = () => {
      if (row.children.length > 1) return;
      if (rules) {
        rule(row,item);
        const related = data.pairs.filter(p => p.keys.includes(item));
        if (related.length) {
          for (const p of related) {
            const button = add(row,"button",p.keys.join(" ↔ ") + " · " + labels()[p.verdict],"link");
            button.onclick = () => focusPair(p);
            add(row,"br");
          }
        } else add(row,"p",tr("לא נמצא כלל מנוגד במיפוי הזה. אין קדימות פעילה.","No opposing rule mapped. No active priority."));
        interactions(row,item);
      } else pair(row,item);
    };
    row.ontoggle = () => { if (row.open) expand(); };
    if (keep.has(row.id)) { expand(); row.open = true; }
  }
}
function focusPair(p) {
  input.value = p.keys[0];
  filter.value = p.verdict;
  limit = data.pairs.length;
  const id = "pair-" + p.id;
  list(new Set([id]));
  const row = document.getElementById(id);
  row.querySelector("summary").focus({preventScroll:true});
  row.scrollIntoView({block:"start"});
}
const expanded = () => new Set([...el("list").querySelectorAll(":scope > details[open]")].map(d => d.id));
function render() {
  const s = data.summary, v = s.results, counts = clear("counts");

  for (const [label,n] of [
    [tr("טיוטות שמופו","Drafts mapped"),s.drafts],
    [tr("זוגות עם תוצאות מנוגדות","Pairs with opposing outcomes"),s.comparisons],
    [tr("לא חלים יחד","Cannot fire together"),v.exclusive],
    [labels().separate,v.separate],
    [tr("הוכרעו לפי קדימות","Resolved by priority"),v.blocked],
    [tr("סתירות שנותרו בתנאים שנבדקו","Open conflicts within the stated conditions"),v.open]
  ]) {
    const row = add(counts,"div");
    add(row,"span",label);
    add(row,"strong",num(n));
  }
  const x = data.expansion, g = data.screen, d = data.discovery;
  const batch = new Set(x.batch.added);
  const pairs = data.pairs.filter(p => p.keys.some(k => batch.has(k)));
  const linked = new Set(pairs.flatMap(p => p.keys).filter(k => batch.has(k)));
  const blocked = pairs.filter(p => p.verdict === "blocked").length;
  const exclusive = pairs.filter(p => p.verdict === "exclusive").length;
  const snapshot = clear("snapshot");
  const repository = "https://github.com/matanpaul/lean-israel-law/";
  add(snapshot,"a",tr("גרסת הקורפוס","Corpus snapshot") + " · " + data.revision.slice(0,8),"link").href = repository + "tree/" + data.revision + "/contributions/drafts";
  add(snapshot,"span"," · Z3 " + data.z3 + " · " + data.lean.split(":").pop());
  coverage();
  riskPanel();
  gapReview();
  overlaps();
  leads();
  el("growth").textContent = tr(
    `בהרחבה הראשונה של ${num(x.previous)} טיוטות בדקנו ${x.pairs.length} זוגות מנוגדים נוספים. ב־${x.results.exclusive} מהם התנאים אינם יכולים להתקיים יחד וב־${x.results.blocked} הקדימות הכריעה.`,
    `The original expansion from ${num(x.previous)} drafts tested ${x.pairs.length} opposing pairs. Of those, ${x.results.exclusive} cannot trigger together and ${x.results.blocked} need a priority to prevent a conflict.`);
  el("batch").textContent = tr(
    `מתוך ${num(batch.size)} התוספות בקבוצה הקודמת, ${linked.size} טיוטות משתתפות ב־${pairs.length} זוגות מנוגדים. ב־${exclusive} התנאים שוללים זה את זה וב־${blocked} הופעלה קדימות. נכללו גם ${x.batch.repairs.length} טיוטות שתוקנו בעקבות משוב.`,
    `Of the ${num(batch.size)} additions in the earlier batch, ${linked.size} participate in ${pairs.length} opposing pairs. In ${exclusive}, the triggers exclude one another. In ${blocked}, a priority applies. The audit also covers ${x.batch.repairs.length} drafts corrected after review.`);
  el("screen").textContent = tr(
    `מתוך ${num(g.total_pairs)} זוגות אפשריים, ב־${num(g.shared_pairs)} יש קלט באותו שם וטיפוס. בדקנו אותם בהנחה שהקלט משותף. ב־${num(g.factored_pairs)} זוגות אפשר לשלב דוגמאות נפרדות כשהדגל המשותף היחיד כבוי. שם זהה אינו מוכיח זהות משפטית.`,
    `Of ${num(g.total_pairs)} possible pairs, ${num(g.shared_pairs)} share an input name and type. We tested what happens if these inputs refer to the same facts. For ${num(g.factored_pairs)} pairs we could combine individual witnesses with the sole shared flag set to false. A matching name does not establish a legal connection.`);
  el("mutations").textContent = tr(
    `Lean בדקה ${num(d.examples)} דוגמאות ואת התנאים ההכרחיים בכל הטיוטות. Z3 בדק ${num(d.inequalities)} שינויים בגבולות. הדוגמאות זיהו ${num(d.mutations.covered)} שינויים ו־${d.mutations.equivalent} היו שקולים למקור.`,
    `Lean checked ${num(d.examples)} examples and every draft’s necessary condition. Z3 tested ${num(d.inequalities)} boundary edits. Examples caught ${num(d.mutations.covered)} and ${d.mutations.equivalent} were equivalent to the original.`);
  const cards = clear("examples");
  for (const [atom,body] of [
    ["zjoin.unemployment_voluntary_stop",tr(
      "במודל, מבוטח שעומד בתנאי הזכאות הכלליים ועזב מרצונו ללא הצדקה מפעיל גם את החריג בימים 1–90. החריג גובר רק לגבי היום שנבדק.",
      "A worker meets the general eligibility test and left voluntarily without justification. On days 1–90 the modeled exclusion defeats the general claim for the day under review.")],
    ["zjoin.guided_tour_hearing_system",tr(
      "באותו סיור, הפטור חל במודל עד 200 מ״ר או בפחות מ־30 סיורים בשנה. החובה שנבדקה דורשת שטח גדול יותר ולפחות 30 סיורים. אין חפיפה.",
      "The modeled exemption covers up to 200 m² or fewer than 30 tours a year. The duty requires a larger area and at least 30 tours. Using the same area and count rules out overlap.")]
  ]) {
    const p = data.pairs.find(pair => pair.atom === atom);
    const card = add(cards,"article",undefined,"audit-paper");
    add(card,"small",labels()[p.verdict],p.verdict);
    add(card,"h3",topics()[atom]);
    add(card,"p",body);
    add(card,"button",tr("בדיקת הזוג ←","Inspect pair →"),"link").onclick = () => focusPair(p);
  }
  el("delta").textContent = tr(
    "הבדיקה הראשונה צמצמה את מספר הסתירות מ־"+s.baseline.open+" ל־"+s.firstReview.open+". בעקבות עיון נוסף בפסיקה, בתקנות ובהיסטוריה החקיקתית הוספנו שתי קדימויות מותנות. בתנאים שנבדקו לא נותרה סתירה. אם תנאי חסר, המקרה דורש בדיקה נוספת.",
    "The first review reduced "+s.baseline.open+" conflicts to "+s.firstReview.open+". After checking judgments, regulations and legislative history, we added two conditional priorities. No conflict remains within those conditions. Cases outside them still need review.");
  const stories = clear("stories");
  for (const [k,l,title,body] of [
    ["R2935355L60","R2970213L51",tr("האם הודעה בזמן מספיקה?","Is timely notice enough?"),
     tr("הקונה הודיע בזמן. אם המוכר הוכיח שהקונה ידע על אותו ליקוי בעת החתימה ולא היה צפוי תיקון, ההודעה לבדה אינה מקימה זכות לתיקון במודל.","The buyer gave notice on time. If the seller proves the buyer knew of that same defect at signing and no correction was expected, notice alone cannot support the modeled repair claim.")],
    ["R3098661L7956","R3098661L7980",tr("מה קורה לאגרת השינוי?","What happens to the fee?"),
     tr("האגרה מחושבת גם כשיש פטור. המודל פוטר מתשלום רק כשזו אגרת אותו היתר והעבודה לאחר השינוי היא לצורכי הרשות עצמה.","The gross charge is still calculated. The model exempts payment only for the same permit fee when the changed work serves the municipal applicant’s own needs.")],
  ]) {
    const p = data.pairs.find(p => p.keys.includes(k) && p.keys.includes(l));
    const card = add(stories,"article",undefined,"audit-paper");
    const basis = p.review?.treatment === "case" ? tr("יישום פסיקה","Case law") : tr("פרשנות חקיקה","Statutory interpretation");
    add(card,"small",basis,p.verdict);
    add(card,"h3",title);
    add(card,"p",body);
    add(card,"button",tr("בדיקת הזוג ←","Inspect pair →"),"link").onclick = () => focusPair(p);
  }
  for (const [id,keys,theorem] of [
    ["door-links",["R3098661L1081","R3098661L8141"],"panicThreshold"],
    ["payment-links",["R3099041L3024","R3099041L3027"],"paymentBoundary"]
  ]) {
    const links = clear(id);
    for (const k of keys) {
      add(links,"a","§" + byId(k).section,"link").href = linkRoot() + "drafts/" + k + ".json";
      add(links,"span"," · ");
    }
    add(links,"bdi","Scenarios.lean · " + theorem);
  }
  el("scope").textContent = tr(
    "מיפינו "+num(s.effects)+" תוצאות ב־"+s.revisions+" גרסאות מקור. מתוך "+num(s.issues)+" סוגיות, "+s.shared_issues+" משותפות לכמה כללים. רק ב־"+s.opposed_issues+" סוגיות נמצאו תוצאות מנוגדות, ב־"+s.opposed_rules+" טיוטות. כל יתר הסוגיות נותרו ללא הכרעת קדימות.",
    "We mapped "+num(s.effects)+" consequences across "+s.revisions+" source revisions. Of "+num(s.issues)+" issues, "+s.shared_issues+" are shared by multiple drafts. Only "+s.opposed_issues+" issues contain opposing outcomes, involving "+s.opposed_rules+" drafts. All other issues have no priority decision.");
  el("priorities").textContent = tr(
    "קודדנו "+s.priorities.express+" יחסי קדימות לפי הוראות מפורשות. הוספנו שמונה לפי פרשנות החקיקה ושניים לפי הנמקה בפסיקה. כלל חזק יותר גובר רק אם הוא חל ולא נדחה בעצמו. "+s.priorities.candidate+" הצעות נוספות לא הופעלו.",
    "We encoded "+s.priorities.express+" priorities based on explicit provisions. The reviews add eight statutory inferences and two priorities based on judicial reasoning. A stronger rule overrides another only if it applies and survives its own exceptions. We left "+s.priorities.candidate+" proposed priorities inactive.");
  list(expanded());
}
try {
  const response = await fetch("consequences-data.json" + new URL(import.meta.url).search);
  if (!response.ok) throw Error();
  data = await response.json();
  input.oninput = filter.onchange = () => { limit = 30; list(); };
  el("reset").onclick = () => { input.value = ""; filter.value = "reviewed"; filter.onchange(); };
  el("more").onclick = () => { limit += 50; list(expanded()); };
  for (const [id,value] of [["all","rules"],["added","added"],["revised","revised"],["wave","wave"],["linked","linked"],["extended","extended"],["followup","followup"],["cohort","cohort"],["batch-rules","batchRules"],["batch-pairs","batchPairs"],["repairs","repairs"],["expansion","expansion"],["reviewed","reviewed"],["scoped","scoped"],["new-pairs","newPairs"],["new-rules","newRules"]]) {
    el(id).onclick = () => {
      input.value = "";
      filter.value = value;
      filter.onchange();
      filter.focus({preventScroll:true});
      el("explore").scrollIntoView();
    };
  }
  window.addEventListener("hashchange",()=>{if (location.hash==="#audit-language-note") el("language-note").open=true;});
  render();
  el("results").hidden = false;
  const params = new URL(location.href).searchParams;
  const view = params.get("view");
  const risk=params.get("risk");
  if (risk || location.hash==="#audit-risks") {
    for (const [name,report] of Object.entries(data.risks)) {
      const f=report.findings.find(f=>f.proofs.includes(risk));
      if (name===risk || f) {
        currentRisk=name==="facts"?"gaps":name;
        currentCase=f?f.proofs[0]:"";
        riskPanel();
        break;
      }
    }
    el("risks").scrollIntoView();
    if (currentCase) el("risk-cases").querySelector("details[open]").scrollIntoView({block:"nearest"});
  }
  if (location.hash==="#audit-followups") el("followups").scrollIntoView();
  const gap=params.get("gap");
  if (view==="gaps" || data.gapReview.rows.some(r=>r.proof===gap)) {
    el("gap-panel").open=true;
    if (gap) { el("gap-query").value=gap; el("gap-query").oninput(); }
    el("gap-panel").scrollIntoView();
  } else if (location.hash==="#audit-gap-review") el("gap-review").scrollIntoView();
  const overlap=params.get("overlap");
  if (view==="overlaps" || data.overlaps.rows.some(r=>String(r.proof)===overlap)) {
    el("overlap-panel").open=true;
    if (overlap) { el("overlap-query").value="#"+overlap; overlaps(); }
    el("overlap-panel").scrollIntoView();
  } else if (location.hash==="#audit-overlaps") el("overlaps").scrollIntoView();
  const lead=params.get("lead");
  if (view==="leads" || data.investigation.rows.some(r=>String(r.proof)===lead)) {
    el("lead-panel").open=true;
    if (lead) { el("lead-query").value="#"+lead; leads(); }
    el(lead?"lead-panel":"leads").scrollIntoView();
  }
  if (Object.hasOwn(data.rules,params.get("rule"))) focusRule(params.get("rule"));
  if ([...filter.options].some(o => o.value === view)) {
    filter.value = view;
    filter.onchange();
    el("explore").scrollIntoView();
  } else if (location.hash === "#audit-rescreen") {
    el("rescreen").scrollIntoView();
  } else if (location.hash === "#audit-latest") {
    el("latest").scrollIntoView();
  }
  if (location.hash==="#audit-language-note") { el("language-note").open=true; el("language-note").scrollIntoView(); }
  const target = params.get("pair");
  const selected = data.pairs.find(p => p.keys.join("-") === target);
  if (selected) focusPair(selected);
  document.addEventListener("langchange",render);
} catch {
  el("counts").textContent = tr("טעינת הנתונים נכשלה. אפשר להוריד את קובץ הראיות.","The data could not load. Download the evidence archive to inspect the results.");
}
