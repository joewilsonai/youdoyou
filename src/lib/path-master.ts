import {importSource,importLines} from "./resume-import";
import {editLine} from "./resume-writing";
import {fact} from "./resume-evidence";
import type {MasterResume} from "./types";

const month = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const date = "(?:" + month + "\\.?\\s+|(?:0?[1-9]|1[0-2])/)?(?:19|20)\\d{2}(?:-(?:0[1-9]|1[0-2]))?";
const tenure = new RegExp("\\b"+date+"\\s*(?:[-–—]|to)\\s*(?:"+date+"|present|current|now)\\b","i");
const role = /\b(?:intern|supervisor|manager|analyst|sergeant|specialist|engineer|developer|director|controller|associate|welder|nurse|lead|technician|assistant|coordinator|designer|accountant|operator|consultant|officer|clerk|mechanic|administrator|teacher|executive|president|vp|founder)\b/i;
const city = /^[\p{L} .'-]+, [A-Z]{2}$/u;

const workHeading = /^(?:(?:work |professional |employment |relevant )?(?:experience|history)|work stuff|employment)\s*:?$/i;
const otherHeading = /^(?:education|(?:technical )?skills|summary|certifications|projects|additional information|references)\s*:?$/i;
const heading = (s:string)=>workHeading.test(s)||otherHeading.test(s);
function fields(s:string){
  return s.replace(tenure,"").split(/[|·\t]|\s+(?:[-/–—]|at)\s+|\s{2,}|,\s+(?=[\p{L} .'-]+, [A-Z]{2}$)/u).map(fact).filter(Boolean);
}

// Keep empty cells until the header has identified all three required fields.
// A malformed row must never donate a duty to a neighboring employer.
function tableRows(lines:string[]){
  const rows:string[]=[];
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    const split=(s:string)=>s.includes("\t") ? s.split("\t").map(fact)
      : s.trim().replace(/^\||\|$/g,"").split("|").map(fact);
    if(/[|\t]/.test(line)){
      const keys=split(line);
      if(keys.length===2 && keys.every(heading)){
        const columns=keys.map(k=>[k]);
        while(i+1<lines.length&&/[|\t]/.test(lines[i+1])){
          const cells=split(lines[i+1]);
          if(cells.length!==2)break;
          i++;
          columns.forEach((column,j)=>{if(cells[j])column.push(cells[j]);});
        }
        rows.push(...columns[0],...columns[1]);
        continue;
      }
      const title=keys.findIndex(k=>/^(?:job title|title|role|position)$/i.test(k));
      const company=keys.findIndex(k=>/^(?:company|employer|organization)$/i.test(k));
      const dates=keys.findIndex(k=>/^(?:dates?|period|tenure|employment dates)$/i.test(k));
      const notes=keys.findIndex(k=>/^(?:achievements?|accomplishments?|duties|responsibilities|description|highlights?)$/i.test(k));
      const location=keys.findIndex(k=>/^(?:city|location)$/i.test(k));
      if(title>=0&&company>=0&&dates>=0){
        while(i+1<lines.length&&/[|\t]/.test(lines[i+1])){
          const cells=split(lines[++i]);
          if(cells.every(v=>/^:?-+:?$/.test(v)))continue;
          if(cells.length!==keys.length||!cells[title]||!cells[company]||
            cells[dates].match(tenure)?.[0]!==cells[dates]){
            rows.push("Additional information");
            continue;
          }
          rows.push("Experience",[cells[title],cells[company],cells[location],cells[dates]].filter(Boolean).join(" | "));
          if(cells[notes])rows.push("- "+cells[notes].replace(/^[-*•]\s*/,""));
        }
        continue;
      }
    }
    rows.push(line.trim());
  }
  return rows;
}

// Preserve columns before normalizing whitespace. A date on its own may
// identify a role next to it, but never join entries through a blank line.
function prepare(raw:string){
  const rows=tableRows(raw.split(/\r?\n/));
  const prepared=[...rows];
  let outsideWork=false;
  for(let i=0;i<rows.length;i++){
    if(workHeading.test(rows[i]) || rows[i].startsWith("=== SOURCE RESUME:"))outsideWork=false;
    if(/^(?:education|projects|certifications|references)\s*:?$/i.test(rows[i]))outsideWork=true;
    if(outsideWork||!tenure.test(rows[i])||/^[*•-]/.test(rows[i]))continue;
    const base=fields(rows[i]);
    const candidate=(j:number)=>j>0&&prepared[j]&&rows[j].length<130&&!heading(rows[j])&&!tenure.test(rows[j])&&!/^[*•-]|[.!?]$|@|\d{7}/.test(rows[j]);
    const range=rows[i].match(tenure)![0];
    // A heading may be split across up to three contiguous lines. Prefer a
    // complete heading on one side over a guess spanning two different jobs.
    const pair=(parts:string[])=>parts.filter(x=>!city.test(x)).length===2&&parts.some(x=>role.test(x));
    const groups=[[],[i-1],[i+1]];
    if(!base.length)groups.push([i-2,i-1],[i+1,i+2],[i-1,i+1]);
    for(const group of groups){
      if(!group.every(candidate))continue;
      const parts=[...base,...group.flatMap(j=>fields(rows[j]))];
      if(!pair(parts))continue;
      const title=parts.find(x=>role.test(x));
      const company=parts.find(x=>x!==title&&!city.test(x));
      if(!title||!company)continue;
      const where=parts.find(x=>city.test(x));
      prepared[i]=["Experience",[title,company,where,range].filter(Boolean).join(" | ")].join("\n");
      for(const j of group)prepared[j]="";
      break;
    }
    // importLines removes empty rows. Preserve an actual break beside an
    // unresolved date so its fallback cannot join two separate headings.
    if(prepared[i]===rows[i] && i>=2 && (!rows[i-1]||!rows[i-2])){
      const boundary=!rows[i-1]?i-1:i-2;
      if(boundary>0 && rows[boundary-1] && role.test(rows[boundary-1]) && !tenure.test(rows[boundary-1])){
        prepared[boundary]="Experience";
      }
    }
  }
  return prepared.map((s,i)=>{
    if(i<4&&!tenure.test(s)&&(/@|\d{7}/.test(s)||i===0))return fields(s).join(" | ");
    if((i===0||!rows[i-1])&&/^(?:[\p{L}+#.() -]{1,42},\s*){2,}[\p{L}+#.() -]{1,42}$/u.test(s)
      && /(?:fluent|advanced|proficient|Excel|Outlook|Sheets|SQL|JavaScript|Spanish|Python)/i.test(s))return "Skills\n"+s;
    if(/^(?:[A-Z]{2,6}\s+.{0,50}license active|BLS (?:renewed|active))/i.test(s))return "Certifications\n"+s.replace(/\s+\/\s+/g," | ")+"\nAdditional information";
    if(/^(?:high school diploma|nursing diploma|BBA |BA |BS |MBA )/i.test(s))return "Education\n"+s;
    if(/^(?:tools|skills) [-–] /i.test(s))return "Skills\n"+s.slice(s.indexOf(" ")+3);
    return s;
  }).join("\n");
}

export function readMaster(raw:string):MasterResume {
  if(raw.length>30000)throw new Error("Try a résumé under 30,000 characters.");
  const data=importSource(importLines(prepare(raw)),{});
  const experience=(data.experience||[]).map((row,index)=>({...row,id:"exp-"+(index+1),bullets:row.bullets.map(b=>{
    const edited=editLine(b).replace(/\s+etc\.?$/i,"").trim();
    return edited.replace(/^\p{Ll}/u,first=>first.toUpperCase())+(/[.!?]$/.test(edited)?"":".");
  })}));
  return {...data,fullName:data.fullName||"",phone:data.phone||"",location:data.location||"",email:data.email||"",
    summary:data.summary||"",headline:data.headline||"",targetRoles:[],experience,projects:data.projects||[],
    certifications:data.certifications||[],education:data.education||[],coreCompetencies:data.coreCompetencies||[]};
}
