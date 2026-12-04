// Academic calculation engine. Pending prior-grade selections are temporary and never saved.
export type Module = {code:string;credits:number;fee:number|null;grade:string;type?:string};
const points:Record<string,number>={'A+':4,'A':4,'A-':3.7,'B+':3.3,'B':3,'B-':2.7,'C+':2.3,'C':2,'C-':1.7,'D':1,'I':0,'F':0};
const creditGrades=new Set(Object.keys(points).filter(x=>x!=='F'));
const repeatable=new Set(['C-','D','I','F']);
export const accepted=new Set([...Object.keys(points),'T','X','-','PENDING']);
export function normalizeGrade(value:unknown):string{
  if(value===null||value===undefined)return '-';
  const s=String(value).trim().toUpperCase().replaceAll('−','-');
  return ['PENDING RESULT','RESULT PENDING','RESULTS PENDING','PENDING RESULTS','PENDING...','PENDING…'].includes(s)?'PENDING':s||'-';
}

// Independent, award-specific theoretical completion plans. Diploma and Higher
// Diploma use their own level GPAs; degree uses overall GPA and earned credits.
// All Level 1/2 modules count towards the relevant award, per supplied policy.
type AuditRow={code:string;credits:number;fee:number|null;type:string;grade:string;previous_grade:string|null;
 effective_grade:string;earned_credits:number;compulsory_satisfied:boolean};
type PlannedStep={code:string;level:number;type:string;previous_grade:string;current_grade:string;
 target_grade:string;credits:number;additional_credits:number;action:string;pending:boolean;required:boolean};
type AwardPlan={award:string;status:string;eligible_now:boolean;feasible:boolean;modules:PlannedStep[];
 message:string;projected_credits:number;projected_gpa:number|null;projected_lgpas:(number|null)[];
 projected_completed:number[];projected_eligible:boolean;pending_count:number;
 assumptions:string};
function planAwards(rows:AuditRow[],currentCredits:number,currentGpa:number|null,levelGpas:(number|null)[],
 diploma:boolean,higher:boolean,degree:boolean,minCredits:number,minGpa:number):Record<string,AwardPlan>{
 const awards=[{key:'diploma',name:'Diploma',required:[1],isEligible:diploma},
  {key:'higher_diploma',name:'Higher Diploma',required:[1,2],isEligible:higher},
  {key:'degree',name:'Degree',required:[] as number[],isEligible:degree}];
 const out:Record<string,AwardPlan>={};
 for(const award of awards){
   const relevant=(r:AuditRow)=>award.key==='degree'||award.required.includes(Number(r.code[3]));
   const required=(r:AuditRow)=>award.key==='degree'?r.type==='C':award.required.includes(Number(r.code[3]));
   const eligibleNow=award.isEligible;
   // Pending results may be optimistically projected but are never treated as confirmed.
   const chooseAction=(r:AuditRow)=>{
     const grade=r.effective_grade;
     if(r.grade==='PENDING'&&grade==='X')return null;
     let target:string|null=null;
     if(grade==='T'||grade==='-'||grade==='PENDING')target='A+';
     else if(repeatable.has(grade))target='C';
     if(!target)return null;
     // A newly earned grade is not assumed for a previously satisfied module.
     const adds=creditGrades.has(grade)?0:(creditGrades.has(target)?r.credits:0);
     const before=Object.hasOwn(points,grade)?points[grade]*r.credits:0;
     const after=points[target]*r.credits;
     const denAdd=Object.hasOwn(points,grade)?0:r.credits;
     const gain=after-before-minGpa*denAdd;
     const action=r.grade==='PENDING'?`Await pending result; hypothetical ${target} (previous ${r.previous_grade??'not supplied'})`:
       grade==='T'?'Sit examination':grade==='-'?'Register and complete':'Repeat (maximum C)';
     const step:PlannedStep={code:r.code,level:Number(r.code[3]),type:r.type,previous_grade:r.previous_grade,
       current_grade:r.grade==='PENDING'?'PENDING':grade,target_grade:target,credits:r.credits,additional_credits:adds,
       action,pending:r.grade==='PENDING',required:required(r)&&!r.compulsory_satisfied};
     return {r,step,deltaNum:after-before,deltaDen:denAdd,gain,adds};
   };
   const candidates=rows.filter(relevant).map(chooseAction).filter(x=>x!==null) as NonNullable<ReturnType<typeof chooseAction>>[];
   const forced=candidates.filter(x=>required(x.r)&&!x.r.compulsory_satisfied);
   const forcedCodes=new Set(forced.map(x=>x.r.code));
   const notSatisfiable=rows.some(r=>required(r)&&!r.compulsory_satisfied&&!forcedCodes.has(r.code));
   const perLevel=new Map<number,{num:number;den:number}>();
   for(let level=1;level<=3;level++){
     const graded=rows.filter(r=>Number(r.code[3])===level&&Object.hasOwn(points,r.effective_grade));
     perLevel.set(level,{num:graded.reduce((v,r)=>v+points[r.effective_grade]*r.credits,0),
       den:graded.reduce((v,r)=>v+r.credits,0)});
   }
   let totalNum=[...perLevel.values()].reduce((v,x)=>v+x.num,0);
   let totalDen=[...perLevel.values()].reduce((v,x)=>v+x.den,0);
   let credits=currentCredits;
   let selected=[...forced];
   for(const a of forced){const l=perLevel.get(a.step.level)!;l.num+=a.deltaNum;l.den+=a.deltaDen;
     totalNum+=a.deltaNum;totalDen+=a.deltaDen;credits+=a.adds;}
   let feasible=!notSatisfiable;
   const available=candidates.filter(x=>!forcedCodes.has(x.r.code)&&(x.gain>1e-9||(award.key==='degree'&&x.adds>0)));
   if(award.key==='degree'){
     // Find the minimum number of further module actions satisfying both credits
     // and overall GPA. DP keeps highest GPA margin at each action-count/credit state.
     type State={margin:number;chosen:number[]};
     const gap=Math.max(0,minCredits-credits),need=minGpa*totalDen-totalNum;
     let dp=new Map<string,State>([['0:0',{margin:0,chosen:[]}]]);
     available.forEach((a,i)=>{
       const updated=new Map(dp);
       for(const [key,state] of dp){const [count,gain]=key.split(':').map(Number);
         const nextKey=`${count+1}:${Math.min(gap,gain+a.adds)}`;
         const candidate={margin:state.margin+a.gain,chosen:[...state.chosen,i]};
         if(!updated.has(nextKey)||candidate.margin>updated.get(nextKey)!.margin+1e-8)updated.set(nextKey,candidate);
       }dp=updated;
     });
     let best:{count:number;state:State}|null=null;
     for(const [key,state] of dp){const [count,gain]=key.split(':').map(Number);
       if(gain<gap||state.margin+1e-8<need)continue;
       if(best===null||count<best.count||(count===best.count&&state.margin>best.state.margin))best={count,state};
     }
     if(best){selected.push(...best.state.chosen.map(i=>available[i]));}else feasible=false;
   }else{
     // Diploma and Higher Diploma level targets are independent: each extra
     // allowed repeat improves only that level's GPA. Greedy by largest
     // level-specific margin gain minimises the number of repeats.
     for(const level of award.required){
       const current=perLevel.get(level)!;
       const options=available.filter(a=>a.step.level===level).sort((a,b)=>b.gain-a.gain||(a.r.fee??0)-(b.r.fee??0));
       let margin=current.num-minGpa*current.den;
       for(const a of options){if(current.den>0&&margin>=-1e-8)break;
         selected.push(a);current.num+=a.deltaNum;current.den+=a.deltaDen;
         totalNum+=a.deltaNum;totalDen+=a.deltaDen;credits+=a.adds;margin+=a.gain;
       }
       if(current.den===0||current.num+1e-8<minGpa*current.den)feasible=false;
     }
   }
   // Recompute projections from precisely the recommended module changes.
   const changed=new Map(selected.map(x=>[x.r.code,x.step.target_grade]));
   const projected=rows.map(r=>({...r,effective_grade:changed.get(r.code)??r.effective_grade}));
   const lgpas=[1,2,3].map(level=>{
     const graded=projected.filter(r=>Number(r.code[3])===level&&Object.hasOwn(points,r.effective_grade));
     const den=graded.reduce((v,r)=>v+r.credits,0);
     return den?graded.reduce((v,r)=>v+points[r.effective_grade]*r.credits,0)/den:null;
   });
   const projectedDen=projected.filter(r=>Object.hasOwn(points,r.effective_grade)).reduce((v,r)=>v+r.credits,0);
   const projectedGpa=projectedDen?projected.reduce((v,r)=>v+(points[r.effective_grade]??0)*r.credits,0)/projectedDen:null;
   const projectedCredits=projected.filter(r=>creditGrades.has(r.effective_grade)).reduce((v,r)=>v+r.credits,0);
   const projectedComplete=[1,2,3].map(level=>projected.filter(r=>Number(r.code[3])===level).every(r=>creditGrades.has(r.effective_grade)||r.effective_grade==='X'));
   const projectedDegree=projectedCredits>=minCredits&&projectedGpa!==null&&projectedGpa>=minGpa-1e-8&&projected.every(r=>r.type!=='C'||creditGrades.has(r.effective_grade)||r.effective_grade==='X');
   const projectedDiploma=projectedComplete[0]&&lgpas[0]!==null&&lgpas[0]>=minGpa-1e-8;
   const projectedHD=projectedDiploma&&projectedComplete[1]&&lgpas[1]!==null&&lgpas[1]>=minGpa-1e-8;
   const possible=award.key==='degree'?projectedDegree:award.key==='diploma'?projectedDiploma:projectedHD;
   if(!possible)feasible=false;
   const steps=selected.map(x=>x.step).sort((a,b)=>Number(b.required)-Number(a.required)||a.level-b.level||a.code.localeCompare(b.code));
   const pendingCount=steps.filter(s=>s.pending).length;
   const message=eligibleNow?`${award.name} requirements currently satisfied under the supplied results.`:
    feasible?`A theoretical ${award.name} route requires ${steps.length} module action(s): ${steps.filter(s=>s.required).length} needed for module completion, plus any GPA/credit improvements. ${pendingCount?'Pending results must be confirmed.':''}`:
    `No qualifying ${award.name} route could be found within the permitted repeat-grade caps and supplied modules.`;
   out[award.key]={award:award.name,status:eligibleNow?'Met':feasible?'Possible (best case)':'No qualifying route',
     eligible_now:eligibleNow,feasible,modules:eligibleNow?[]:feasible?steps:[],message,
     projected_credits:eligibleNow?currentCredits:projectedCredits,
     projected_gpa:eligibleNow?currentGpa:projectedGpa,
     projected_lgpas:eligibleNow?levelGpas:lgpas,
     projected_completed:projectedComplete.map(x=>Number(x)),projected_eligible:eligibleNow||possible,
     pending_count:pendingCount,assumptions:'Best-case only: C maximum for repeatable grades below C; A+ possible after T or no previous result. Await pending results; nothing is saved.'};
 }
 return out;
}

type Action={code:string;current_grade:string;target_grade:string;credits:number;additional_credits:number;fee:number|null;delta_num:number;delta_den:number;margin_gain:number;instruction:string;compulsory:boolean;pending:boolean};
export function evaluate(modules:Module[],minCredits=100,minGpa=2,previousGrades:Record<string,string>={},scenarioGrades:Record<string,string>={}){
  let numerator=0,denominator=0,earned=0,compulsoryTotal=0,compulsoryDone=0;
  const rows=[];const actions:Action[]=[];const pendingAssumptions=[];
  for(const m of modules){
    const {code,credits}=m,originalGrade=normalizeGrade(m.grade),fee=m.fee??null;
    const type=(m.type||'C').toUpperCase();
    if(!Number.isInteger(credits)||credits<0||!accepted.has(originalGrade)||!['C','E'].includes(type))throw new Error(`Invalid data for ${code}`);
    const pending=originalGrade==='PENDING';
    const provided=Object.hasOwn(previousGrades,code)?normalizeGrade(previousGrades[code]):null;
    if(provided!==null&&(!pending||!accepted.has(provided)||provided==='PENDING'))throw new Error(`Invalid previous grade for ${code}`);
    const grade=pending&&provided!==null?provided:originalGrade;
    if(Object.hasOwn(points,grade)){numerator+=points[grade]*credits;denominator+=credits;}
    if(creditGrades.has(grade))earned+=credits;
    const done=creditGrades.has(grade)||grade==='X';
    if(type==='C'){compulsoryTotal++;if(done)compulsoryDone++;}
    let status='',instruction='';
    if(pending){status=provided===null?'Result pending':'Result pending — previous grade supplied';instruction=provided===null?(type==='C'?'Compulsory: result pending — select previous grade for a provisional prediction':'Result pending — select previous grade for a provisional prediction'):`Await official result; previous grade ${provided} used for provisional analysis`;}
    else if(grade==='X'){status='Exempted';instruction='No action required';}
    else if(grade==='T'){status='T grade';instruction=type==='C'?'Compulsory: sit this module examination':'Sit this module examination if needed for credits';}
    else if(grade==='-'){status='No recorded result';instruction=type==='C'?'Compulsory: register and complete this module':'Elective: register and complete if additional credits are needed';}
    else if(grade==='F'){status='No credits earned';instruction=type==='C'?'Compulsory: repeat this module to earn credits (maximum C)':'Elective: repeat if additional credits are needed (maximum C)';}
    else if(['C-','D','I'].includes(grade)){status='Credits earned';instruction='Optional repeat for GPA improvement (maximum C)';}
    else{status='Completed';instruction='No action required';}
    rows.push({code,credits,fee,type,grade:originalGrade,previous_grade:provided,effective_grade:grade,earned_credits:creditGrades.has(grade)?credits:0,status,instruction,compulsory_satisfied:done});
    if(pending&&provided!==null){
      const target=(grade==='T'||grade==='-')?'A+':repeatable.has(grade)?'C':grade;
      if(target!==grade){pendingAssumptions.push({code,previous_grade:grade,assumed_grade:target,credits,
        extra_credits:!creditGrades.has(grade)&&creditGrades.has(target)?credits:0,
        delta_num:(points[target]??0)*credits-(points[grade]??0)*credits,
        delta_den:Object.hasOwn(points,grade)?0:credits,
        compulsory:type==='C'});}
    }
    // No new repeat recommendations for a currently pending attempt.
    if(!pending&&(repeatable.has(grade)||grade==='T'||grade==='-')&&credits>0){
      const target_grade=(grade==='T'||grade==='-')?'A+':'C';
      const delta_num=(points[target_grade]-(points[grade]??0))*credits;
      const delta_den=Object.hasOwn(points,grade)?0:credits;
      actions.push({code,current_grade:grade,target_grade,credits,
        additional_credits:['T','-','F'].includes(grade)?credits:0,fee,delta_num,delta_den,
        margin_gain:delta_num-minGpa*delta_den,instruction,compulsory:type==='C',pending:false});
    }
  }
  const gpa=denominator?numerator/denominator:null;
  const missingCompulsory=rows.filter(m=>m.type==='C'&&!m.compulsory_satisfied).map(m=>m.code);
  const academic_thresholds_met=earned>=minCredits&&gpa!==null&&gpa>=minGpa-1e-10&&missingCompulsory.length===0;
  const credit_gap=Math.max(0,minCredits-earned),needed_margin=minGpa*denominator-numerator;
  // Include mandatory unfinished compulsory modules in every completion plan.
  const forced=actions.filter(a=>a.compulsory&&missingCompulsory.includes(a.code));
  const optional=actions.filter(a=>!forced.includes(a));
  const fixedCredit=forced.reduce((n,a)=>n+a.additional_credits,0);
  const fixedMargin=forced.reduce((n,a)=>n+a.margin_gain,0);
  const remainingGap=Math.max(0,credit_gap-fixedCredit);
  // Dynamic programming: minimum action count, subject to credits and GPA margin.
  type State={margin:number;chosen:number[]};
  let states=new Map<string,State>([['0,0',{margin:0,chosen:[]}]]);
  for(let i=0;i<optional.length;i++){
    const next=new Map(states),action=optional[i];
    for(const [key,state] of states){const [count,gain]=key.split(',').map(Number);
      const nk=`${count+1},${Math.min(remainingGap,gain+action.additional_credits)}`;
      const candidate={margin:state.margin+action.margin_gain,chosen:[...state.chosen,i]};
      if(!next.has(nk)||candidate.margin>next.get(nk)!.margin+1e-8)next.set(nk,candidate);
    }states=next;
  }
  let best:{count:number;cost:number;state:State}|null=null;
  if(!academic_thresholds_met&&missingCompulsory.every(code=>forced.some(a=>a.code===code))){
    for(const [key,state] of states){const [count,gain]=key.split(',').map(Number);
      if(gain<remainingGap||state.margin+fixedMargin+1e-8<needed_margin)continue;
      const selected=[...forced,...state.chosen.map(i=>optional[i])];
      if(!selected.length)continue;
      const cost=selected.reduce((s,a)=>s+(a.fee??0),0),totalCount=count+forced.length;
      if(best===null||totalCount<best.count||(totalCount===best.count&&cost<best.cost))best={count:totalCount,cost,state};
    }
  }
  let recommended_plan=null;
  if(best!==null){
    const selected=[...forced,...best.state.chosen.map(i=>optional[i])];
    const projectedNumerator=numerator+selected.reduce((s,a)=>s+a.delta_num,0);
    const projectedDenominator=denominator+selected.reduce((s,a)=>s+a.delta_den,0);
    recommended_plan={modules:selected.map(a=>({code:a.code,current_grade:a.current_grade,assumed_grade:a.target_grade,
      additional_credits:a.additional_credits,instruction:a.instruction,listed_fee:a.fee,compulsory:a.compulsory})),
      projected_credits:earned+selected.reduce((s,a)=>s+a.additional_credits,0),
      projected_gpa:projectedDenominator?projectedNumerator/projectedDenominator:null,
      listed_fees_sum:selected.reduce((s,a)=>s+(a.fee??0),0),
      note:'Best-case scenario: A+ assumed for T/no-result modules, C for repeats; compulsory completion required. These are not guaranteed grades.'};
  }
  const simulatedNum=numerator+pendingAssumptions.reduce((s,a)=>s+a.delta_num,0);
  const simulatedDen=denominator+pendingAssumptions.reduce((s,a)=>s+a.delta_den,0);
  const simulatedCredits=earned+pendingAssumptions.reduce((s,a)=>s+a.extra_credits,0);
  const pendingSuccess=new Set(pendingAssumptions.filter(a=>a.compulsory).map(a=>a.code));
  const simulatedMissing=missingCompulsory.filter(code=>!pendingSuccess.has(code));
  const pending_projection={credits:simulatedCredits,gpa:simulatedDen?simulatedNum/simulatedDen:null,
    compulsory_remaining:simulatedMissing.length,academic_thresholds_met:simulatedCredits>=minCredits&&simulatedDen>0&&simulatedNum/simulatedDen>=minGpa-1e-10&&simulatedMissing.length===0,
    assumptions:pendingAssumptions,note:'Illustrative upper-bound outcome for pending attempts, not an official prediction. Actual pending grades are unknown.'};
  // Level GPA (LGPA) includes every graded module in the level, including electives.
  // T, X, pending and '-' do not enter numerator or denominator.
  // Award completion follows the user's literal "all modules in that level" rule;
  // an X exemption satisfies the module, while contributing no credit/GPA.
  const levels=([1,2,3] as const).map(level=>{
    const levelRows=rows.filter(m=>m.code.startsWith(`ITE${level}`));
    const graded=levelRows.filter(m=>Object.hasOwn(points,m.effective_grade));
    const numerator=graded.reduce((s,m)=>s+points[m.effective_grade]*m.credits,0);
    const denominator=graded.reduce((s,m)=>s+m.credits,0);
    const outstanding=levelRows.filter(m=>!m.compulsory_satisfied).map(m=>m.code);
    return {level,total:levelRows.length,completed:levelRows.length-outstanding.length,
      outstanding,earned_credits:levelRows.reduce((s,m)=>s+m.earned_credits,0),
      gpa_credits:denominator,lgpa:denominator?numerator/denominator:null,
      complete:levelRows.length>0&&outstanding.length===0};
  });
  const diploma_eligible=levels[0].complete&&levels[0].lgpa!==null&&levels[0].lgpa>=minGpa-1e-10;
  const higher_diploma_eligible=diploma_eligible&&levels[1].complete&&levels[1].lgpa!==null&&levels[1].lgpa>=minGpa-1e-10;
  const award_plans=planAwards(rows,earned,gpa,levels.map(l=>l.lgpa),diploma_eligible,higher_diploma_eligible,academic_thresholds_met,minCredits,minGpa);
  let scenario=null;
  if(Object.keys(scenarioGrades).length){
    const updates=new Map<string,string>();
    for(const [code,raw] of Object.entries(scenarioGrades)){
      const module=rows.find(m=>m.code===code);
      if(!module)throw Error(`Unknown simulation module ${code}`);
      const proposed=normalizeGrade(raw),original=module.effective_grade;
      if(!Object.hasOwn(points,proposed))throw Error(`Choose a letter grade for ${code}`);
      if(module.grade==='PENDING'&&module.previous_grade===null)
        throw Error(`Choose previous result for pending module ${code} first`);
      if(original==='X')throw Error(`${code} is exempted and cannot be simulated`);
      const allowed=repeatable.has(original)?['F','I','D','C-','C'].includes(proposed):
        original==='T'||original==='-'||module.grade==='PENDING'&&original==='-'||module.grade==='PENDING'&&original==='T';
      // For an existing grade >= C, no repeat is permitted; preserve unchanged grades.
      if(!allowed&&proposed!==original)throw Error(`${code}: only grades below C can be repeated (maximum C); T or no-result modules have no cap`);
      if(repeatable.has(original)&&points[proposed]>2)throw Error(`${code}: repeat grades cannot exceed C`);
      if(repeatable.has(original)&&(points[proposed]<points[original]||(original==='I'&&proposed==='F')))
        throw Error(`${code}: the existing highest grade cannot decrease in a projection`);
      updates.set(code,proposed);
    }
    const modified=modules.map(m=>updates.has(m.code)?{...m,grade:updates.get(m.code)!}:m);
    // Omit previous-grade selections for simulated pending modules, while retaining
    // them for any other pending entries in the hypothetical evaluation.
    const remainingPrior=Object.fromEntries(Object.entries(previousGrades).filter(([code])=>!updates.has(code)));
    const projected=evaluate(modified,minCredits,minGpa,remainingPrior);
    scenario={grades:Object.fromEntries(updates),earned_credits:projected.earned_credits,
      gpa:projected.gpa,credit_gap:projected.credit_gap,levels:projected.levels,
      compulsory_remaining:projected.compulsory_remaining,
      academic_thresholds_met:projected.academic_thresholds_met,
      diploma_eligible:projected.diploma_eligible,higher_diploma_eligible:projected.higher_diploma_eligible,
      note:'Hypothetical grade(s) only. Official grades and Supabase records are not changed.'};
  }
  return {earned_credits:earned,gpa,gpa_included_credits:denominator,academic_thresholds_met,credit_gap,
    minimum_credits:minCredits,minimum_gpa:minGpa,modules:rows,recommended_plan,award_plans,levels,diploma_eligible,higher_diploma_eligible,scenario,
    compulsory_total:compulsoryTotal,compulsory_completed:compulsoryDone,compulsory_remaining:missingCompulsory.length,
    missing_compulsory:missingCompulsory,pending_projection,
    repeatable_count:rows.filter(m=>repeatable.has(m.grade)).length,t_count:rows.filter(m=>m.grade==='T').length,
    exempt_count:rows.filter(m=>m.grade==='X').length,no_result_count:rows.filter(m=>m.grade==='-').length,
    pending_count:rows.filter(m=>m.grade==='PENDING').length,
    pending_unresolved:rows.filter(m=>m.grade==='PENDING'&&m.previous_grade===null).map(m=>m.code)};
}
