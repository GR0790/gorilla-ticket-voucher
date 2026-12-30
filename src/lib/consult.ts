/**
 * 채널톡 1:1 상담 연결 + 고객 식별.
 *
 * 상담 버튼을 누르면 이름·휴대폰 번호를 한 번만 받아 저장하고,
 * 그 값으로 채널톡 memberId / profile 을 만들어 부트합니다.
 * (gorilla-ticket · gongryong-pay 와 동일한 키·포맷: grpay_name / grpay_phone,
 *  memberId = 숫자만인 휴대폰 번호, profile = { name, mobileNumber })
 */
export const CHANNEL_PLUGIN_KEY = "b065b9cc-1f27-4780-a688-7d3e28d21b67";

const MEMBER_HASH_ENDPOINT = "https://channeltalk-member-hash.benzman0790.workers.dev/";

async function fetchMemberHash(memberId: string): Promise<string | null> {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 6000) : null;
  try {
    const res = await fetch(MEMBER_HASH_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId }),
      credentials: "omit",
      cache: "no-store",
      signal: controller ? controller.signal : undefined,
    });
    if (!res.ok) throw new Error(`member hash ${res.status}`);
    const data: unknown = await res.json();
    const hash = (data as { memberHash?: unknown } | null)?.memberHash;
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) throw new Error("invalid member hash");
    return hash;
  } catch (err) {
    console.warn("memberHash fetch failed", err);
    return null;
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

/* Google Ads 전환 — 상담 정보 입력 후 '상담 시작하기' 클릭 시 발동 (gorilla-ticket 과 동일한 계정/액션) */
const GOOGLE_ADS_SEND_TO = "AW-18305764899/-6hZCI6o8cwcEKOc75hE";

const NAME_KEY = "grpay_name";
const PHONE_KEY = "grpay_phone";

export interface Customer {
  name: string;
  phone: string; // 숫자만 (예: 01012345678)
}

type Listener = (open: boolean) => void;
let listener: Listener | null = null;
/** boot 실패 시 모달이 아직 마운트되기 전이면, 마운트되는 즉시 열리도록 표시해 둡니다. */
let pendingModalOpen = false;

export function getSavedCustomer(): Customer | null {
  if (typeof window === "undefined") return null;
  try {
    const name = window.localStorage.getItem(NAME_KEY);
    const phone = window.localStorage.getItem(PHONE_KEY);
    if (name && phone) return { name, phone };
  } catch {
    /* 저장소 접근이 막힌 환경에서는 매번 입력받습니다. */
  }
  return null;
}

export function saveCustomer(customer: Customer) {
  try {
    window.localStorage.setItem(NAME_KEY, customer.name);
    window.localStorage.setItem(PHONE_KEY, customer.phone);
  } catch {
    /* 저장 실패는 상담 연결 자체를 막지 않습니다. */
  }
}

/** 저장된 이름·번호(grpay_name·grpay_phone)를 비웁니다. */
export function clearSavedCustomer() {
  try {
    window.localStorage.removeItem(NAME_KEY);
    window.localStorage.removeItem(PHONE_KEY);
  } catch {
    /* 저장소에 접근할 수 없는 환경은 무시합니다. */
  }
}

/** boot 실패 시 다시 열 입력 모달(ConsultModal)을 찾습니다. */
function openInputModal() {
  if (listener) {
    listener(true);
    return;
  }
  pendingModalOpen = true;
}

/**
 * [에러 안전장치] ChannelIO("boot", ..., callback) 콜백에서 error가 있거나 user가 비어 있을 때의 공통 처리.
 * 저장된 grpay_name·grpay_phone을 지우고, shutdown 후 안내를 띄우고 입력 모달을 다시 엽니다.
 * 정상 부트(error 없음 + user 있음)이면 아무 것도 하지 않고 false를 반환합니다.
 */
export function handleBootProblem(error: unknown, user: unknown, notify = true): boolean {
  if (!error && user) return false;
  clearSavedCustomer();
  try {
    window.ChannelIO?.("shutdown");
  } catch {
    /* 아직 부트되지 않은 경우 무시 */
  }
  if (notify) {
    try {
      window.alert(
        "상담 연결에 문제가 있어 저장된 정보를 다시 확인해야 합니다.\n성함과 연락처를 다시 입력해 주세요.",
      );
    } catch {
      /* alert를 막는 환경은 무시합니다. */
    }
  }
  openInputModal();
  return true;
}

export function onlyDigits(value: string) {
  return value.replace(/[^0-9]/g, "");
}

/** 010-0000-0000 형태로 자동 하이픈 */
export function formatPhone(value: string) {
  const raw = onlyDigits(value).slice(0, 11);
  if (raw.length < 4) return raw;
  if (raw.length < 8) return `${raw.slice(0, 3)}-${raw.slice(3)}`;
  if (raw.length < 11) return `${raw.slice(0, 3)}-${raw.slice(3, 7)}-${raw.slice(7)}`;
  return `${raw.slice(0, 3)}-${raw.slice(3, 7)}-${raw.slice(7, 11)}`;
}

export function isValidPhone(value: string) {
  return /^010-\d{4}-\d{4}$/.test(value);
}

declare global {
  interface Window {
    bootChannelAndShow?: (name: string, phone: string) => void;
    gorillaHandleBootError?: (error: unknown, user: unknown, notify?: boolean) => boolean;
    gtag?: (...args: unknown[]) => void;
    ChannelIO?: {
      (command: string, payload?: unknown, callback?: (error: unknown, user: unknown) => void): void;
      q?: unknown[];
    };
  }
}

// index.html 의 window.bootChannelAndShow 콜백이 부트 실패 시 호출할 수 있게 연결합니다.
if (typeof window !== "undefined") {
  window.gorillaHandleBootError = handleBootProblem;
}

/** 상담 폼 제출 = 전환. 전환 스크립트가 없거나 차단되어도 상담 연결은 계속됩니다. */
export function trackConsultConversion() {
  if (typeof window === "undefined") return;
  try {
    if (typeof window.gtag === "function") {
      window.gtag("event", "conversion", { send_to: GOOGLE_ADS_SEND_TO });
    }
  } catch {
    /* 전환 기록 실패는 상담 연결을 막지 않습니다. */
  }
}

/** 이름·번호로 채널톡을 부트하고 메신저를 엽니다. */
export function bootChannelAndShow(customer: Customer) {
  if (typeof window === "undefined") return;
  const phone = onlyDigits(customer.phone);
  if (typeof window.bootChannelAndShow === "function") {
    window.bootChannelAndShow(customer.name, phone);
    return;
  }
  const ChannelIO = window.ChannelIO;
  if (!ChannelIO) return;
  try {
    ChannelIO("shutdown");
  } catch {
    /* 아직 부트되지 않은 경우 무시 */
  }
  void fetchMemberHash(phone).then((memberHash) => {
    if (!memberHash) {
      window.alert("상담 연결에 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.");
      return;
    }
    ChannelIO(
      "boot",
      {
        pluginKey: CHANNEL_PLUGIN_KEY,
        hideChannelButtonOnBoot: true,
        memberId: phone,
        memberHash,
        profile: { name: customer.name, mobileNumber: phone },
      },
      (error, user) => {
        // [에러 안전장치] 부트 실패 → 저장값 정리·안내 후 입력 모달을 다시 엽니다.
        if (handleBootProblem(error, user, true)) return;
        saveCustomer(customer); // 정상 부트가 확인된 뒤에만 저장합니다.
        ChannelIO("showMessenger");
      },
    );
  });
}

export function subscribeConsultModal(fn: Listener) {
  listener = fn;
  if (pendingModalOpen) {
    pendingModalOpen = false;
    fn(true);
  }
  return () => {
    if (listener === fn) listener = null;
  };
}

/**
 * 상담 버튼의 단일 진입점.
 * 저장된 고객 정보가 있으면 바로 연결, 없으면 이름·연락처 모달을 엽니다.
 */
export function openConsult() {
  if (typeof window === "undefined") return;
  const saved = getSavedCustomer();
  if (saved) {
    bootChannelAndShow(saved);
    return;
  }
  if (listener) {
    listener(true);
    return;
  }
  // 모달이 아직 마운트되지 않은 예외 상황: 저장된 정보 없이 메신저만 엽니다.
  if (typeof window.ChannelIO === "function") {
    window.ChannelIO(
      "boot",
      { pluginKey: CHANNEL_PLUGIN_KEY, hideChannelButtonOnBoot: true },
      (error, user) => {
        // [에러 안전장치] 익명 부트 실패 → 남아 있는 저장값만 정리하고 입력 모달을 엽니다.
        if (handleBootProblem(error, user, false)) return;
        window.ChannelIO?.("showMessenger");
      },
    );
  }
}

/** 모달에서 제출했을 때 — 전환 기록 후 채널톡 연결 */
export function submitCustomer(input: { name: string; phone: string }) {
  const customer: Customer = { name: input.name.trim(), phone: onlyDigits(input.phone) };
  // [에러 안전장치] 제출 시점에 먼저 localStorage에 저장하지 않습니다.
  // 부트 성공이 확인된 뒤에만 저장하고, 실패하면 handleBootProblem이
  // 저장값을 지우고 안내 후 입력 모달을 다시 엽니다(차단 번호로 인한 먹통 방지).
  trackConsultConversion();
  listener?.(false);
  bootChannelAndShow(customer);
}
