import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { createSupabaseAdminClient, db, resetDb } from "./fake-supabase.mjs";
import { GET as access } from "../src/app/api/access/route.ts";
import { GET as callback } from "../src/app/auth/callback/route.ts";
import { POST as login } from "../src/app/api/owner/sign-in/route.ts";
import { getSupabaseBrowserClient } from "../src/lib/supabase/browser.ts";
import { readPreviewAccess } from "../src/lib/preview-client.ts";

const origin = "https://app.example.test";
const url = origin + "/api/owner/sign-in";
const owner = {
  id:"11111111-1111-4111-8111-111111111111", email:"owner@example.test",
  email_confirmed_at:"2025-01-01T00:00:00Z", is_anonymous:false,
};
const other = { ...owner, id:"22222222-2222-4222-8222-222222222222" };
const email = owner.email;
const code = "02176542";
const config = {
  NEXT_PUBLIC_SUPABASE_URL:"https://fixture.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY:"fixture-public",
  SUPABASE_SERVICE_ROLE_KEY:"fixture-private", YDY_DEDICATED_DB:"true", NEXT_PUBLIC_YDY_DEDICATED_DB:"true",
  YDY_OWNER_EMAIL_LOGIN:"true", YDY_OWNER_ID:owner.id, YDY_APP_ORIGIN:origin, YDY_PREVIEW_OPEN:"false",
};
const post = (body, changes = {}) => login(new NextRequest(url, {
  method:"POST", headers:{ origin,"content-type":"application/json", ...changes }, body:JSON.stringify(body),
}));
const mode = async () => (await access(new Request(origin + "/api/access"))).json();
const reply = (user = owner) => Response.json({
  user, token_type:"bearer", expires_in:3600, refresh_token:"fixture-refresh", access_token:"fixture-access",
});
const denied = async (r, status) => {
  assert.equal(r.status,status);
  assert.match(r.headers.get("cache-control"),/no-store/);
  assert.equal(r.headers.has("set-cookie"),false);
  assert.deepEqual(await r.json(),{ok:false});
};

let lookup, calls;
beforeEach(t => {
  resetDb();
  Object.assign(process.env,config);
  lookup = t.mock.fn(async () => ({ data:{user:owner}, error:null }));
  const admin = createSupabaseAdminClient().auth.admin;
  admin.getUserById = lookup;
  t.after(() => { delete admin.getUserById; });
  calls = t.mock.method(globalThis,"fetch",async () => { throw Error("offline"); });
});

test("only a configured guest can discover the login method; owner details stay private",async () => {
  const expected = {status:"guest",owner:false,enabled:false,login:"email"};
  assert.deepEqual(await mode(),expected);
  calls.mock.mockImplementation(async () => Response.json(expected));
  assert.deepEqual(await readPreviewAccess(),expected);
  db.user = owner;
  assert.deepEqual(await mode(),{status:"active",owner:true,enabled:true});
  db.user = other;
  assert.equal((await mode()).status,"closed");
  assert.equal(lookup.mock.callCount(),0);
});

test("sign-in stays disabled on incomplete, mismatched or open deployments",async () => {
  for (const key of Object.keys(config).filter(k => k !== "YDY_OWNER_EMAIL_LOGIN")) {
    delete process.env[key];
    assert.equal((await mode()).login,undefined,key);
    await denied(await post({email}),404);
    process.env[key]=config[key];
  }
  process.env.NEXT_PUBLIC_YDY_DEDICATED_DB="false";
  assert.equal(getSupabaseBrowserClient(),null);
  Object.assign(process.env,config,{YDY_PREVIEW_OPEN:"true"});
  await denied(await post({email}),404);
  Object.assign(process.env,config,{YDY_OWNER_ID:"invalid"});
  await denied(await post({email}),404);
  Object.assign(process.env,config,{YDY_APP_ORIGIN:"https://other.example.test"});
  await denied(await post({email}),404);
  Object.assign(process.env,config,{YDY_OWNER_EMAIL_LOGIN:"false"});
  assert.equal((await mode()).login,"google");
  await denied(await post({email}),404);
  assert.equal(lookup.mock.callCount(),0);
  assert.equal(calls.mock.callCount(),0);
});

test("same-site JSON requires the exact canonical origin and valid email and code",async () => {
  for (const headers of [{origin:""},{origin:"null"},{origin:"https://wrong.example.test"},
    {"sec-fetch-site":"cross-site"},{"content-type":"text/plain"}]) {
    const response=await post({email},headers);
    assert.ok([400,403,415].includes(response.status));
    assert.equal(response.headers.has("set-cookie"),false);
  }
  await denied(await login(new NextRequest(url,{ method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({email}) })),403);
  for (const body of [{},null,{email:"not-an-email"},{email:"a".repeat(260)+"@example.test"},
    {email,code:123456},{email,code:null},{email,code:""},{email,code:"-10101"},{email,code:"12345678901"}]) {
    await denied(await post(body),400);
  }
  assert.equal(lookup.mock.callCount(),0);
  assert.equal(calls.mock.callCount(),0);
});

test("send checks the typed address, never creates a user or exposes availability or rate limits",async () => {
  calls.mock.mockImplementation(async () => Response.json({}));
  const sent = await post({email:"  OWNER@example.test  "});
  assert.equal(sent.status,200);
  assert.equal(sent.headers.has("set-cookie"),false);
  assert.deepEqual(await sent.json(),{ok:true});
  assert.deepEqual(lookup.mock.calls[0].arguments,[owner.id]);
  assert.equal(calls.mock.callCount(),1);
  const [path,opts] = calls.mock.calls[0].arguments;
  assert.equal(path,config.NEXT_PUBLIC_SUPABASE_URL+"/auth/v1/otp");
  const body = JSON.parse(opts.body);
  assert.equal(body.email,email);
  assert.equal(body.create_user,false);
  assert.doesNotMatch(JSON.stringify(opts),/fixture-private/);
  calls.mock.mockImplementation(async () => Response.json({message:"private diagnostic"},{status:429}));
  const throttled=await post({email});
  assert.equal(throttled.status,200);
  assert.deepEqual(await throttled.json(),{ok:true});
  assert.equal(calls.mock.callCount(),2);
  for (const [candidate,identity] of [["someone@example.test",owner],[email,other],[email,null],
    [email,{...owner,email_confirmed_at:null}],[email,{...owner,is_anonymous:true}]]) {
    lookup.mock.mockImplementation(async()=>({data:{user:identity},error:null}));
    const suppressed=await post({email:candidate});
    assert.equal(suppressed.status,200);
    assert.deepEqual(await suppressed.json(),{ok:true});
    assert.equal(suppressed.headers.has("set-cookie"),false);
    await denied(await post({email:candidate,code}),400);
  }
  assert.equal(calls.mock.callCount(),2);
});

test("verification stages SSR cookies and releases only confirmed owner sessions",async () => {
  for (const identity of [other,{...owner,email:"changed@example.test"},{...owner,is_anonymous:true},
    {...owner,email_confirmed_at:null}]) {
    calls.mock.mockImplementation(async () => reply(identity));
    await denied(await post({email,code}),400);
  }
  calls.mock.mockImplementation(async () => reply());
  const verified = await post({email,code});
  assert.equal(verified.status,200);
  assert.deepEqual(await verified.json(),{ok:true});
  assert.match(verified.headers.get("cache-control"),/no-store/);
  assert.match(verified.headers.get("set-cookie"),/sb-fixture-auth-token=.*Secure.*SameSite=lax/i);
  const [path,opts] = calls.mock.calls.at(-1).arguments;
  assert.equal(path,config.NEXT_PUBLIC_SUPABASE_URL+"/auth/v1/verify");
  const submitted=JSON.parse(opts.body);
  assert.equal(submitted.email,email);
  assert.equal(submitted.token,code);
  assert.equal(submitted.type,"email");
  assert.doesNotMatch(JSON.stringify(opts),/fixture-private/);
  calls.mock.mockImplementation(async () => Response.json({ message:"used code", code:"otp_expired" },{status:403}));
  await denied(await post({email,code}),400);
});

test("email mode rejects OAuth callbacks and suppresses provider errors",async () => {
  for (const q of ["code=secret","error=denied&error_description=private"]) {
    const res = await callback(new Request(origin + "/auth/callback?" + q));
    const target = new URL(res.headers.get("location"));
    assert.equal(target.origin,origin);
    assert.equal(target.pathname,"/");
    assert.ok(target.searchParams.has("auth_error"));
    assert.doesNotMatch(target.href,/secret|denied|private/);
  }
  assert.equal(calls.mock.callCount(),0);
});
