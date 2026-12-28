import {test} from "node:test";
import assert from "node:assert/strict";
import {parseReasonReview, demoReasonReview, buildReasonPrompt} from "../src/lib/reason-review.ts";

const sentence="I am very excited about the opportunity to help clinics find earlier appointments for patients.";
const option="I’m excited to help clinics find earlier appointments for patients.";
const answer={focus:"wordy",quote:"about the opportunity",option:1};
test("a suggestion is rebuilt from the applicant's own sentence",()=>{
  const prompt = buildReasonPrompt(sentence,"Scheduler","Clinic");
  assert.deepEqual(JSON.parse(prompt.userPrompt),{title:"Scheduler",company:"Clinic",sentence,options:[option]});
  const result=parseReasonReview(sentence,{...answer,suggestion:"I led teams at 20 clinics."});
  assert.deepEqual(result,{focus:"wordy",quote:answer.quote,suggestion:option});
  assert.equal(demoReasonReview(sentence).suggestion,option);
  assert.equal(parseReasonReview(sentence,{...answer,option:0}).suggestion,undefined);
});
test("reviews cannot introduce a quote or borrow evidence from the posting",()=>{
  for (const change of [{quote:"Clinic manager"},{quote:123},{focus:"constructor"},{option:2},{option:"1"}]) {
    assert.equal(parseReasonReview(sentence,{...answer,...change}),null);
  }
  const other = "I trained 15 people. I never managed them.";
  assert.equal(parseReasonReview(other,{focus:"specific",quote:"trained 15",option:1}).suggestion,undefined);
  assert.equal(parseReasonReview(other,answer),null);
  const careful = "I am really excited about the opportunity to help if I have enough support.";
  assert.equal(parseReasonReview(careful,answer).suggestion,undefined);
});
