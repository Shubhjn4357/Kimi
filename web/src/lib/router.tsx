"use client";

import React, { useCallback, useMemo } from "react";
import NextLink, { type LinkProps } from "next/link";
import {
  useRouter as useNextRouter,
  usePathname,
  useParams as useNextParams,
  useSearchParams as useNextSearchParams,
} from "next/navigation";

type CustomLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  to: string;
  replace?: boolean;
  prefetch?: boolean;
  state?: unknown;
};

/**
 * Drop-in Link wrapper mapping react-router `to` prop to Next.js `Link`.
 */
export function Link({ to, replace, prefetch, state: _state, children, ...rest }: CustomLinkProps) {
  return (
    <NextLink href={to} replace={replace} prefetch={prefetch} {...(rest as Partial<LinkProps>)}>
      {children}
    </NextLink>
  );
}

/**
 * Drop-in `useNavigate` hook backed by Next.js App Router.
 */
export function useNavigate() {
  const router = useNextRouter();
  return useCallback(
    (to: string | number, options?: { replace?: boolean; state?: unknown }) => {
      if (typeof to === "number") {
        if (to < 0) router.back();
        else router.forward();
        return;
      }
      if (options?.replace) {
        router.replace(to);
      } else {
        router.push(to);
      }
    },
    [router]
  );
}

/**
 * Drop-in `useLocation` hook backed by Next.js `usePathname`.
 */
export function useLocation() {
  const pathname = usePathname() || "/";
  return useMemo(() => ({ pathname, search: "", hash: "", state: null as any }), [pathname]);
}

/**
 * Drop-in `useParams` hook backed by Next.js `useParams`.
 */
export function useParams<T extends Record<string, string | string[] | undefined> = Record<string, string>>() {
  return useNextParams() as T;
}

/**
 * Drop-in `useSearchParams` hook backed by Next.js `useSearchParams` + `useRouter`.
 */
export function useSearchParams(): [
  URLSearchParams,
  (next: Record<string, string> | URLSearchParams, opts?: { replace?: boolean }) => void
] {
  const searchParams = useNextSearchParams();
  const router = useNextRouter();
  const pathname = usePathname() || "/";

  const setSearchParams = useCallback(
    (next: Record<string, string> | URLSearchParams, opts?: { replace?: boolean }) => {
      const params = next instanceof URLSearchParams ? next : new URLSearchParams(next);
      const qs = params.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      if (opts?.replace) {
        router.replace(target);
      } else {
        router.push(target);
      }
    },
    [pathname, router]
  );

  const stableParams = useMemo(
    () => new URLSearchParams(searchParams?.toString() || ""),
    [searchParams]
  );

  return [stableParams, setSearchParams];
}

export function Outlet() {
  return null;
}
