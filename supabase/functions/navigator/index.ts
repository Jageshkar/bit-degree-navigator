import {createClient} from 'npm:@supabase/supabase-js@2';
import ExcelJS from 'npm:exceljs@4.4.0';
import {Buffer} from 'node:buffer';
import {accepted,evaluate,normalizeGrade,type Module} from './engine.ts';

const url=Deno.env.get('SUPABASE_URL')||'';
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const allowedOrigin=Deno.env.get('NAVIGATOR_ALLOWED_ORIGIN')||'';
const db=createClient(url,secret,{auth:{autoRefreshToken:false,persistSession:false}});
function response(data:unknown,status=200,origin=''){
  return new Response(typeof data==='string'?data:JSON.stringify(data),{status,headers:{
    'Content-Type':typeof data==='string'?'text/csv; charset=utf-8':'application/json; charset=utf-8',
    'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'no-store',
    ...(typeof data==='string'?{'Content-Disposition':'attachment; filename="bit_eligible_students.csv"'}:{})
  }});
}
function cors(origin:string){return {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type',
  'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Vary':'Origin'};}
function cellText(cell:ExcelJS.Cell|undefined):string{
  const value=cell?.value;
  if(value===null||value===undefined)return '';
  if(typeof value==='object'){
    if('result' in value)return String(value.result??'');
    if('text' in value)return String(value.text??'');
    return '';
  }
  return String(value).trim();
}
function parseWorkbook(buffer:ArrayBuffer){
  const wb=new ExcelJS.Workbook();
  return wb.xlsx.load(Buffer.from(buffer)).then(()=>{
    const sheet=wb.worksheets[0];if(!sheet)throw new Error('No worksheet found');
    const header=sheet.getRow(1),creditRow=sheet.getRow(2),third=sheet.getRow(3);
    const thirdLabel=cellText(third.getCell(1)).trim().toUpperCase();
    const hasFee=['FEE','FEES','MODULE FEE','MODULE FEES'].includes(thirdLabel);
    const hasType=thirdLabel==='TYPE';
    const typeRow=hasType?third:(hasFee&&cellText(sheet.getRow(4).getCell(1)).trim().toUpperCase()==='TYPE'?sheet.getRow(4):null);
    const moduleList:{code:string;credits:number;fee:number|null;type:string;col:number}[]=[];const seenCode=new Set<string>();
    for(let col=2;col<=header.cellCount;col++){
      const code=cellText(header.getCell(col)).toUpperCase();if(!code)continue;
      if(!/^[A-Z]{2,6}\d{3,5}$/.test(code))throw new Error(`Column ${col}: invalid module code ${code}`);
      if(seenCode.has(code))throw new Error(`Duplicate module ${code}`);seenCode.add(code);
      const credits=Number(cellText(creditRow.getCell(col)));
      if(!Number.isInteger(credits)||credits<0)throw new Error(`${code}: credits must be a non-negative integer`);
      const feeText=hasFee?cellText(third.getCell(col)):'';
      const fee=feeText?Number(feeText):null;
      if(fee!==null&&(!Number.isFinite(fee)||fee<0))throw new Error(`${code}: invalid fee`);
      const type=typeRow?cellText(typeRow.getCell(col)).trim().toUpperCase():'C';
      if(!['C','E'].includes(type))throw new Error(`${code}: module type must be C or E`);
      moduleList.push({code,credits,fee,type,col});
    }
    if(!moduleList.length)throw new Error('No module columns found');
    const students:{registration:string}[]=[],results:{registration:string;code:string;grade:string}[]=[];const regs=new Set<string>();
    for(let r=3+(hasFee?1:0)+(typeRow?1:0);r<=sheet.rowCount;r++){
      const row=sheet.getRow(r),registration=cellText(row.getCell(1)).toUpperCase();if(!registration)continue;
      if(!/^E[A-Z0-9]{4,20}$/.test(registration))throw new Error(`Row ${r}: invalid registration number`);
      if(regs.has(registration))throw new Error(`Row ${r}: duplicate student ${registration}`);
      regs.add(registration);students.push({registration});
      for(const m of moduleList){const grade=normalizeGrade(cellText(row.getCell(m.col)));
        if(!accepted.has(grade))throw new Error(`Row ${r}, ${registration}, ${m.code}: invalid grade ${grade}`);
        results.push({registration,code:m.code,grade});
      }
    }
    if(!students.length)throw new Error('No student rows found');
    return {modules:moduleList.map(({code,credits,fee,type})=>({code,credits,fee,type})),students,results,fee_row_detected:hasFee,type_row_detected:!!typeRow};
  });
}
async function allRows<T>(table:string,columns:string):Promise<T[]>{
  const output:T[]=[];let from=0;
  for(;;){const {data,error}=await db.from(table).select(columns).range(from,from+999);
    if(error)throw Error(error.message);output.push(...(data as T[]));if(!data||data.length<1000)break;
    from+=1000;if(from>1_000_000)throw Error('Dataset exceeds safety limit');
  }return output;
}
function escapeCsv(x:unknown){const s=String(x??'');return /[",\r\n]/.test(s)?`"${s.replaceAll('"','""')}"`:s;}
Deno.serve(async(req)=>{
  const origin=req.headers.get('origin')||'';
  // Only the configured GitHub Pages site may invoke this API from a browser.
  if(!allowedOrigin||origin!==allowedOrigin)return response({detail:'Origin is not allowed'},403,'null');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors(origin)});
  try{
    // WARNING: Intentionally public demo. NO authentication or access control.
    // Do not deploy this variant with genuine student information.
    const pathname=new URL(req.url).pathname;const route=pathname.split('/navigator/')[1]||'';
    if(req.method==='POST'&&route==='upload'){
      const form=await req.formData(),file=form.get('file');
      if(!(file instanceof File)||!file.name.toLowerCase().endsWith('.xlsx'))return response({detail:'Select an .xlsx workbook'},400,origin);
      if(file.size>15_000_000)return response({detail:'Maximum file size is 15 MB'},413,origin);
      let parsed;
      try{parsed=await parseWorkbook(await file.arrayBuffer());}catch(err){return response({detail:String((err as Error).message)},422,origin);}
      const {data,error}=await db.rpc('navigator_replace_dataset',{payload:parsed});
      if(error)throw Error(error.message);
      return response({...data,fee_row_detected:parsed.fee_row_detected,type_row_detected:parsed.type_row_detected,message:'Workbook imported successfully'},200,origin);
    }
    if(req.method==='GET'&&route==='summary'){
      const students=await allRows<{registration:string}>('navigator_students','registration');
      const modules=await allRows<{code:string;credits:number;fee:number|null;type:string}>('navigator_modules','code,credits,fee,type');
      const results=await allRows<{registration:string;code:string;grade:string}>('navigator_results','registration,code,grade');
      const byStudent=new Map<string,Map<string,string>>();
      for(const r of results){if(!byStudent.has(r.registration))byStudent.set(r.registration,new Map());byStudent.get(r.registration)!.set(r.code,r.grade);}
      const stats={students:students.length,modules:modules.length,eligible:0,credit_shortage:0,gpa_shortage:0,both_shortages:0,gpa_unavailable:0};
      for(const s of students){const grades=byStudent.get(s.registration)||new Map();
        const report=evaluate(modules.map(m=>({...m,grade:grades.get(m.code)||'-'})));
        if(report.academic_thresholds_met)stats.eligible++;
        else if(report.gpa===null)stats.gpa_unavailable++;
        else if(report.credit_gap&&report.gpa<2)stats.both_shortages++;
        else if(report.credit_gap)stats.credit_shortage++;else stats.gpa_shortage++;
      }return response(stats,200,origin);
    }
    if((req.method==='GET'||req.method==='POST')&&route.startsWith('students/')){
      const registration=decodeURIComponent(route.substring('students/'.length)).trim().toUpperCase();
      const {data:student,error}=await db.from('navigator_students').select('registration').eq('registration',registration).maybeSingle();
      if(error)throw Error(error.message);if(!student)return response({detail:'Registration number not found'},404,origin);
      const {data:modules,error:moduleError}=await db.from('navigator_modules').select('code,credits,fee,type').order('code');
      if(moduleError)throw Error(moduleError.message);
      const {data:results,error:resultError}=await db.from('navigator_results').select('code,grade').eq('registration',registration);
      if(resultError)throw Error(resultError.message);
      const grades=new Map((results||[]).map(x=>[x.code,x.grade]));
      let previousGrades:Record<string,string>={};
      let scenarioGrades:Record<string,string>={};
      if(req.method==='POST'){
        const payload=await req.json().catch(()=>null);
        if(!payload||typeof payload!=='object'||Array.isArray(payload)||!payload.previous_grades||
           typeof payload.previous_grades!=='object'||Array.isArray(payload.previous_grades))
          return response({detail:'previous_grades object is required'},400,origin);
        previousGrades=payload.previous_grades;
        if(payload.scenario_grades!==undefined){
          if(!payload.scenario_grades||typeof payload.scenario_grades!=='object'||Array.isArray(payload.scenario_grades))
            return response({detail:'scenario_grades must be an object'},422,origin);
          scenarioGrades=payload.scenario_grades;
        }
        const pendingCodes=new Set((results||[]).filter(r=>normalizeGrade(r.grade)==='PENDING').map(r=>r.code));
        if(Object.keys(previousGrades).some(code=>!pendingCodes.has(code)||typeof previousGrades[code]!=='string'||
            !accepted.has(normalizeGrade(previousGrades[code]))||normalizeGrade(previousGrades[code])==='PENDING'))
          return response({detail:'Invalid previous grade selection'},422,origin);
      }
      if(Object.keys(scenarioGrades).length>50||Object.values(scenarioGrades).some(x=>typeof x!=='string'))
        return response({detail:'Invalid scenario choices (maximum 50 modules)'},422,origin);
      let report;
      try{report=evaluate((modules||[]).map(m=>({...m,grade:grades.get(m.code)||'-'})) as Module[],100,2,previousGrades,scenarioGrades);}
      catch(err){return response({detail:String((err as Error).message)},422,origin);}
      return response({...report,registration},200,origin);
    }
    if(req.method==='GET'&&route==='eligible.csv'){
      const students=await allRows<{registration:string}>('navigator_students','registration');
      const modules=await allRows<{code:string;credits:number;fee:number|null;type:string}>('navigator_modules','code,credits,fee,type');
      const results=await allRows<{registration:string;code:string;grade:string}>('navigator_results','registration,code,grade');
      const byStudent=new Map<string,Map<string,string>>();
      for(const r of results){if(!byStudent.has(r.registration))byStudent.set(r.registration,new Map());byStudent.get(r.registration)!.set(r.code,r.grade);}
      const lines=['Registration Number, Earned Credits,GPA'];
      for(const s of students){const grades=byStudent.get(s.registration)||new Map();
        const res=evaluate(modules.map(m=>({...m,grade:grades.get(m.code)||'-'})));
        if(res.academic_thresholds_met)lines.push([s.registration,res.earned_credits,res.gpa!.toFixed(4)].map(escapeCsv).join(','));
      }return response(lines.join('\r\n')+'\r\n',200,origin);
    }
    return response({detail:'Unknown endpoint'},404,origin);
  }catch(err){console.error(err);return response({detail:'Server error. Check Edge Function logs.'},500,origin);}
});
