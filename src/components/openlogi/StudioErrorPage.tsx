import type { ErrorComponentProps, NotFoundRouteProps } from '@tanstack/react-router'
import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeft,
  AudioLines,
  FlaskConical,
  Monitor,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Scale,
  Sun,
  Usb,
} from 'lucide-react'
import { useTheme } from 'next-themes'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'

import { LegalDisclaimerDialog, StudioLegalFooter } from '#/components/openlogi/LegalNotice'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'

interface ErrorCopySpec {
  code: number
  isServerError: boolean
  tone: 'primary' | 'destructive' | 'warning'
  title: string
  subtitle: string
}

interface ExtractedErrorInfo {
  status: number
  message: string
}

const APP_VERSION = import.meta.env.VITE_APP_VERSION

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'Auto', icon: Monitor },
] as const

const emptySubscribe = () => () => {}

function readObjectProp(obj: object, key: string): unknown {
  return Reflect.get(obj, key)
}

function getErrorCopySpec(code: number): ErrorCopySpec {
  if (code === 404) {
    return {
      code: 404,
      isServerError: false,
      tone: 'primary',
      title: 'Page not found',
      subtitle: 'No studio route matches this address.',
    }
  }

  if (code === 502) {
    return {
      code: 502,
      isServerError: true,
      tone: 'destructive',
      title: 'Bad gateway',
      subtitle: 'Upstream service returned an invalid response.',
    }
  }

  if (code === 503) {
    return {
      code: 503,
      isServerError: true,
      tone: 'warning',
      title: 'Temporarily unavailable',
      subtitle: 'The studio is busy right now. Try again shortly.',
    }
  }

  if (code === 504) {
    return {
      code: 504,
      isServerError: true,
      tone: 'warning',
      title: 'Request timed out',
      subtitle: 'The server took too long to respond.',
    }
  }

  const normalized = code >= 500 && code <= 599 ? code : 500
  return {
    code: normalized,
    isServerError: true,
    tone: 'destructive',
    title: 'Something went wrong',
    subtitle: 'An unexpected studio error interrupted this view.',
  }
}

function extractErrorInfo(error: unknown, defaultStatus: number): ExtractedErrorInfo {
  if (!error) {
    return { status: defaultStatus, message: '' }
  }

  let status = defaultStatus
  let message = ''

  if (error instanceof Response) {
    status = error.status >= 400 ? error.status : defaultStatus
    message = error.statusText || `HTTP ${error.status}`
  } else if (error instanceof Error) {
    message = error.message
    const statusProp = readObjectProp(error, 'status')
    const statusCodeProp = readObjectProp(error, 'statusCode')
    if (typeof statusProp === 'number' && statusProp >= 400) {
      status = statusProp
    } else if (typeof statusCodeProp === 'number' && statusCodeProp >= 400) {
      status = statusCodeProp
    }
  } else if (typeof error === 'object' && error !== null) {
    const statusProp = readObjectProp(error, 'status')
    const statusCodeProp = readObjectProp(error, 'statusCode')
    const messageProp = readObjectProp(error, 'message')
    if (typeof statusProp === 'number' && statusProp >= 400) {
      status = statusProp
    } else if (typeof statusCodeProp === 'number' && statusCodeProp >= 400) {
      status = statusCodeProp
    }
    if (typeof messageProp === 'string') {
      message = messageProp
    }
  } else if (typeof error === 'string') {
    message = error
  }

  return { status, message }
}

function getRetryTextClass(tone: ErrorCopySpec['tone']): string {
  if (tone === 'destructive') return 'text-destructive'
  if (tone === 'warning') return 'text-warning'
  return 'text-primary'
}

export function StudioNotFoundPage(_props: NotFoundRouteProps) {
  return <StudioErrorView status={404} />
}

export function StudioErrorBoundaryPage({ error, reset }: ErrorComponentProps) {
  const extracted = extractErrorInfo(error, 500)
  return <StudioErrorView status={extracted.status} message={extracted.message} onReset={reset} />
}

interface StudioErrorViewProps {
  status: number
  message?: string
  onReset?: () => void
}

export function StudioErrorView({ status, message, onReset }: StudioErrorViewProps) {
  const router = useRouter()
  const [legalDialogOpen, setLegalDialogOpen] = useState(false)
  const pathname = useRouterState({
    select: (state) => state.location.pathname || '/',
  })

  const spec = useMemo(() => getErrorCopySpec(status), [status])
  const detailLine = spec.isServerError ? message || spec.subtitle : pathname

  const handleRetry = useCallback(() => {
    onReset?.()
    void router.invalidate()
  }, [onReset, router])

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <StudioErrorHeader onOpenLegal={() => setLegalDialogOpen(true)} />

      <LegalDisclaimerDialog open={legalDialogOpen} onOpenChange={setLegalDialogOpen} />

      <main className="relative z-10 flex flex-1 flex-col justify-center px-4 pb-16 sm:px-7">
        <div className="mx-auto flex w-full max-w-xl flex-col items-center text-center">
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-6 sm:text-left">
            <span className="font-[family-name:var(--font-display)] text-5xl leading-none font-bold tracking-tight text-foreground sm:text-6xl">
              {spec.code}
            </span>

            <span aria-hidden="true" className="hidden h-12 w-px bg-border sm:block" />

            <div className="min-w-0">
              <h1 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight text-foreground">
                {spec.title}
              </h1>
              <p className="mt-1 max-w-sm truncate font-mono text-xs text-muted-foreground">
                {detailLine}
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            {spec.isServerError && (
              <>
                <button
                  type="button"
                  onClick={handleRetry}
                  className={`inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium transition-opacity hover:opacity-80 ${getRetryTextClass(spec.tone)}`}
                >
                  <RefreshCw className="size-3.5" />
                  <span>Try again</span>
                </button>
                <span aria-hidden="true" className="h-3.5 w-px bg-border" />
              </>
            )}

            <Link
              to="/"
              className={`group inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                spec.isServerError
                  ? 'text-muted-foreground hover:text-foreground'
                  : 'text-primary hover:opacity-80'
              }`}
            >
              <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
              <span>Back to Studio</span>
            </Link>
          </div>
        </div>
      </main>

      <StudioLegalFooter
        onOpenLegal={() => setLegalDialogOpen(true)}
        className="mt-auto pt-4 pb-5"
      />
    </div>
  )
}

function StudioErrorHeader({ onOpenLegal }: { onOpenLegal: () => void }) {
  const { theme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

  const activeThemeOption =
    THEME_OPTIONS.find((opt) => opt.id === (mounted ? (theme ?? 'system') : 'system')) ??
    THEME_OPTIONS[2]
  const ActiveThemeIcon = activeThemeOption.icon

  return (
    <header className="relative z-20 w-full shrink-0">
      <div className="mx-auto grid max-w-[1600px] grid-cols-[auto_1fr] items-center gap-2 px-4 py-4 min-[840px]:grid-cols-[1fr_auto_1fr] sm:gap-3 sm:px-7">
        <div className="flex w-fit shrink-0 items-center gap-2 sm:gap-3">
          <Link to="/" className="group flex items-center gap-2 sm:gap-2.5">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-[1.03]">
              <AudioLines className="size-4.5" />
            </div>
            <span className="font-[family-name:var(--font-display)] text-[15px] font-bold tracking-tight whitespace-nowrap text-foreground">
              OpenLogiWeb
            </span>
          </Link>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="hidden items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-primary uppercase shadow-2xs backdrop-blur-md sm:inline-flex">
                Alpha
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6} className="hidden sm:block">
              <span className="font-mono">v{APP_VERSION}</span>
            </TooltipContent>
          </Tooltip>
        </div>

        <div className="hidden justify-center min-[840px]:flex">
          <nav
            aria-label="Studio Mode"
            className="studio-pill inline-flex items-center gap-0.5 rounded-full p-1"
          >
            <Link
              to="/"
              className="rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-all hover:text-foreground"
            >
              Live Hardware
            </Link>
            <Link
              to="/emulate"
              className="rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-all hover:text-foreground"
            >
              Virtual Lab
            </Link>
          </nav>
        </div>

        <div className="flex w-fit items-center justify-end justify-self-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Studio options"
                className="studio-pill inline-flex size-9 items-center justify-center gap-2 rounded-full text-xs font-medium text-muted-foreground transition-colors hover:text-foreground min-[840px]:w-auto min-[840px]:px-3.5"
              >
                <MoreHorizontal className="size-4 min-[840px]:hidden" />
                <ActiveThemeIcon className="hidden size-3.5 text-primary min-[840px]:block" />
                <span className="hidden min-[840px]:inline">{activeThemeOption.label}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem asChild className="min-[840px]:hidden">
                <Link to="/">
                  <Usb className="size-3.5 text-primary" />
                  <span className="flex-1">Live Hardware</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="min-[840px]:hidden">
                <Link to="/emulate">
                  <FlaskConical className="size-3.5 text-primary" />
                  <span className="flex-1">Virtual Lab</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator className="min-[840px]:hidden" />

              <DropdownMenuRadioGroup
                value={activeThemeOption.id}
                onValueChange={(value) => setTheme(value)}
              >
                {THEME_OPTIONS.map((opt) => {
                  const Icon = opt.icon
                  return (
                    <DropdownMenuRadioItem key={opt.id} value={opt.id}>
                      <Icon className="size-3.5 text-muted-foreground" />
                      {opt.label}
                    </DropdownMenuRadioItem>
                  )
                })}
              </DropdownMenuRadioGroup>

              <DropdownMenuSeparator />

              <DropdownMenuItem onSelect={onOpenLegal}>
                <Scale className="size-3.5 text-primary" />
                Legal &amp; Disclaimer
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
