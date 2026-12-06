
import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeOaHealth,
  oaActionPolicy,
  validateOaAuthorization,
  refreshMessage
} from "./adminOaControlPolicyV1.mjs";

const ref =
  "12345678-1234-4234-8234-123456789abc";

function authBody() {
  const url = new URL(
    "https://oauth.zaloapp.com/v4/oa/permission"
  );

  url.searchParams.set("state","A".repeat(32));
  url.searchParams.set(
    "code_challenge","B".repeat(43)
  );
  url.searchParams.set("app_id","qa");
  url.searchParams.set(
    "redirect_uri",
    "https://qa.invalid/api/zalo/oa-callback"
  );

  return {
    success:true,
    data:{
      authorization_url:url.toString(),
      expires_in_seconds:600
    }
  };
}

test("READY allows refresh and reconnect",()=>{
  const p=oaActionPolicy({phase:"READY"});
  assert.equal(p.refresh,true);
  assert.equal(p.reconnect,true);
});

test("HOLD requires issued recovery reference",()=>{
  assert.equal(
    oaActionPolicy({phase:"HOLD"}).reconnect,false
  );
  const p=oaActionPolicy({phase:"HOLD"},ref);
  assert.equal(p.reconnect,true);
  assert.equal(p.refresh,false);
  assert.equal(p.recoveryRef,ref);
});

test("invalid recovery reference is denied",()=>{
  assert.equal(
    oaActionPolicy({phase:"HOLD"},"bad").reconnect,
    false
  );
});

test("READY cannot submit unrelated recovery ref",()=>{
  assert.equal(
    oaActionPolicy({phase:"READY"},ref).recoveryRef,
    null
  );
});

test("all unsafe phases block both actions",()=>{
  for(const phase of [
    "IN_FLIGHT","DISABLED","UNAVAILABLE",
    "CONFIG_MISSING","UNKNOWN",null
  ]) {
    const p=oaActionPolicy({phase},ref);
    assert.equal(p.refresh,false);
    assert.equal(p.reconnect,false);
  }
});

test("unavailable health denies actions",()=>{
  assert.equal(oaActionPolicy(null).refresh,false);
  assert.equal(oaActionPolicy(null).reconnect,false);
});

test("health drops raw tokens and secrets",()=>{
  const data=normalizeOaHealth({
    success:true,
    data:{
      status:"healthy",
      authority_phase:"READY",
      access_token:"SECRET",
      refresh_token:"SECRET",
      app_secret:"SECRET"
    }
  });

  assert.ok(data);
  assert.doesNotMatch(JSON.stringify(data),/SECRET/);
});

test("invalid status response fails closed",()=>{
  assert.equal(normalizeOaHealth(null),null);
  assert.equal(
    normalizeOaHealth({
      success:false,data:{authority_phase:"READY"}
    }),null
  );
});

test("official OAuth URL and expiry are accepted",()=>{
  const p=validateOaAuthorization(authBody(),1000);
  assert.ok(p);
  assert.equal(p.expiresAt,601000);
});

test("foreign hosts and insecure protocols rejected",()=>{
  for(const bad of [
    "https://oauth.zaloapp.com.evil.invalid",
    "http://oauth.zaloapp.com",
    "https://evil.invalid"
  ]) {
    const body=authBody();

    body.data.authorization_url =
      body.data.authorization_url.replace(
        "https://oauth.zaloapp.com",bad
      );

    assert.equal(validateOaAuthorization(body),null);
  }
});

test("duplicated OAuth state rejected",()=>{
  const body=authBody();
  body.data.authorization_url += "&state=bad";
  assert.equal(validateOaAuthorization(body),null);
});

test("invalid authorization lifetime rejected",()=>{
  for(const lifetime of [0,-1,601,null,"600"]) {
    const body=authBody();
    body.data.expires_in_seconds=lifetime;
    assert.equal(validateOaAuthorization(body),null);
  }
});

test("refresh status distinguishes NOT_DUE",()=>{
  assert.notEqual(
    refreshMessage("REFRESHED"),
    refreshMessage("NOT_DUE")
  );

  assert.match(
    refreshMessage("UNKNOWN"),
    /Chưa xác nhận/
  );
});
