import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import { getSocialLogins } from "@/lib/auth-providers";
import { SocialLogin } from "../SocialLogin";
import { Alert } from "@/components/ui/Alert";
import { SOCIAL_PROVIDERS } from "@/lib/social";

export const metadata: Metadata = {
  title: "회원가입",
  description: "역전토익 회원가입. 가입 후 수강증을 올리면 수강생으로 자동 등업됩니다.",
  robots: { index: false },
};

/**
 * 회원가입 — **카카오 · 구글만** (2026-12-29 Alan "그럼 이메일 가입은 일단 없애자" — 기본 메일러로는 인증 메일이 시간당 몇 통이라 1월 등록에 막힌다).
 * 이메일로 이미 가입한 계정은 로그인 화면의 이메일 로그인을 그대로 쓴다.
 */
export default async function SignupPage() {
  const social = await getSocialLogins();
  const anySocial = SOCIAL_PROVIDERS.some((p) => social[p]);
  return (
    <>
      <div className="mb-6 flex flex-col items-center gap-3 text-center">
        <Logo height={30} />
        <h1 className="text-xl font-black text-ink">회원가입</h1>
        <p className="text-sm text-slate">가입 후 수강증을 올리면 수강생으로 자동 등업됩니다.</p>
      </div>
      <SocialLogin enabled={social} mode="signup" />
      {!anySocial && (
        <Alert kind="warning" title="지금은 가입을 받을 수 없어요">
          간편 가입이 잠시 꺼져 있어요. 카카오톡 상담으로 문의해 주세요.
        </Alert>
      )}
      <p className="mt-6 text-center text-sm text-slate">
        이미 회원이신가요?{" "}
        <Link href="/login" className="font-bold text-brand-600 underline-offset-2 hover:underline">
          로그인
        </Link>
      </p>
    </>
  );
}
