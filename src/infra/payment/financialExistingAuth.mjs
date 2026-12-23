import {financialTransport} from './financialTransport.mjs'

// Financial authentication using the existing approved
// Zalo Shell protocol. No new Shell message types.

const SHELL_ORIGIN = 'https://h5.zdn.vn';
const FRONTEND_ORIGIN =
  'https://cinghutangkinhbac.vercel.app';

const deny = () => {
  throw Error('FINANCIAL_HOLD');
};

const validToken = value =>
  typeof value === 'string' &&
  /^[\x21-\x7e]{16,4096}$/.test(value) &&
  !value.includes(',');

function readDevice(storage) {
  const value = JSON.parse(
    storage.getItem('cing_device_reauth_v1')
  );

  if (
    !value ||
    value.version !== 1 ||
    !/^[a-f0-9]{64}$/.test(value.bindingId) ||
    !/^dr1\.[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/
      .test(value.credential) ||
    !(Date.parse(value.expiresAt) > Date.now())
  ) deny();

  return {
    bindingId: value.bindingId,
    credential: value.credential
  };
}

function requestExistingGrant(win) {
  if (win.parent === win) deny();

  const requestId = win.crypto.randomUUID();

  return new Promise((resolve, reject) => {
    let timer;

    function cleanup() {
      clearTimeout(timer);
      win.removeEventListener('message', handler);
    }

    function handler(event) {
      const data = event.data;

      if (
        event.source !== win.parent ||
        event.origin !== SHELL_ORIGIN ||
        data?.type !==
          'ZALO_PHONE_PERMISSION_RESULT' ||
        data.requestId !== requestId
      ) return;

      cleanup();

      if (
        data.success !== true ||
        !validToken(data.miniAccessToken) ||
        !data.phoneToken
      ) {
        reject(Error('FINANCIAL_HOLD'));
        return;
      }

      resolve(data.miniAccessToken);
    }

    win.addEventListener('message', handler);

    timer = setTimeout(() => {
      cleanup();
      reject(Error('FINANCIAL_HOLD'));
    }, 30000);

    try {
      win.parent.postMessage({
        type: 'REQUEST_ZALO_PHONE_PERMISSION',
        requestId
      }, SHELL_ORIGIN);
    } catch {
      cleanup();
      reject(Error('FINANCIAL_HOLD'));
    }
  });
}

export function createExistingFinancialAuth({
  enabled = false,
  win,
  auth,
  currentEpoch,
  transport = financialTransport
} = {}) {

  let busy = false;

  async function open(action = 'login') {

    if (
      enabled !== true ||
      busy ||
      !['login', 'recover'].includes(action) ||
      win?.location?.origin !== FRONTEND_ORIGIN ||
      typeof auth?.getState !== 'function' ||
      typeof currentEpoch !== 'function' ||
      typeof transport !== 'function'
    ) deny();

    const state = auth.getState();

    if (
      state.authenticated !== true ||
      !state.profile?.id ||
      !state.accessToken ||
      typeof state.exchangeFinancial !== 'function'
    ) deny();

    const epoch = currentEpoch();
    const owner = state.profile.id;

    function guard() {
      const now = auth.getState();

      if (
        currentEpoch() !== epoch ||
        now.authenticated !== true ||
        now.profile?.id !== owner ||
        now.accessToken !== state.accessToken
      ) deny();
    }

    busy = true;

    try {
      guard();

      const before = readDevice(win.localStorage);

      const accessToken =
        await requestExistingGrant(win);

      guard();

      const device = readDevice(win.localStorage);

      if (
        device.bindingId !== before.bindingId ||
        device.credential !== before.credential
      ) deny();

      const controller = new AbortController();

      const timer = setTimeout(
        () => controller.abort(), 15000
      );

      let proof;

      try {
        const response = await transport(
          '/api/auth/financial/proof',
          {
            method: 'POST',
            redirect: 'error',
            credentials: 'omit',
            cache: 'no-store',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + accessToken
            },
            body: JSON.stringify({
              bindingId: device.bindingId,
              credential: device.credential,
              purpose: 'issue',
              requestId: null
            })
          }
        );

        if (!response.ok) deny();

        const result = await response.json();

        if (
          Object.keys(result || {}).length !== 1 ||
          typeof result.proof !== 'string' ||
          !/^fp1_[a-f0-9]{64}$/.test(result.proof) ||
          result.proof === accessToken
        ) deny();

        proof = result.proof;

      } finally {
        clearTimeout(timer);
      }

      guard();

      await state.exchangeFinancial(
        action,
        accessToken,
        proof
      );

      guard();

      return true;

    } finally {
      busy = false;
    }
  }

  return Object.freeze({open});
}
