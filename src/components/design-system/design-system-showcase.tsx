"use client";

import * as React from "react";
import {
  Search,
  SlidersHorizontal,
  ShieldCheck,
  PanelRight,
  PanelBottom,
  FileText,
  Wrench,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { VerifiedPhoneBadge } from "@/components/ui/verified-phone-badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerBody,
  DrawerFooter,
  DrawerClose,
} from "@/components/ui/drawer";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableCaption,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkerCardSkeleton } from "@/components/ui/domain-skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";

const BRAND_SWATCHES = [
  {
    name: "Deep Forest Green",
    token: "forest (#153E35)",
    swatchClass: "bg-forest text-ivory",
    note: "Primary institutional anchor",
  },
  {
    name: "Warm Ivory",
    token: "ivory (#F7F5F0)",
    swatchClass: "bg-ivory text-forest border border-border",
    note: "Light canvas background",
  },
  {
    name: "Warm Sand",
    token: "sand (#E8C999)",
    swatchClass: "bg-sand text-forest-900",
    note: "Highlight & trade accent",
  },
  {
    name: "Deep Charcoal",
    token: "charcoal (#171D1A light)",
    swatchClass: "bg-[#171D1A] text-ivory",
    note: "High-contrast body ink",
  },
];

const SEMANTIC_SWATCHES = [
  { name: "Canvas", token: "bg-background", cls: "bg-background text-foreground border border-border" },
  { name: "Card Surface", token: "bg-card", cls: "bg-card text-card-foreground border border-border" },
  { name: "Elevated Surface", token: "bg-surface-elevated", cls: "bg-surface-elevated text-foreground border border-border" },
  { name: "Subtle Well", token: "bg-surface-subtle", cls: "bg-surface-subtle text-brand-ink border border-border" },
  { name: "Interactive Primary", token: "bg-primary", cls: "bg-primary text-primary-foreground" },
  { name: "Success Status", token: "bg-status-success-bg", cls: "bg-status-success-bg text-status-success border border-status-success/30" },
  { name: "Warning Status", token: "bg-status-warning-bg", cls: "bg-status-warning-bg text-status-warning border border-status-warning/30" },
  { name: "Destructive", token: "bg-destructive", cls: "bg-destructive text-destructive-foreground" },
];

const REGIONAL_SCRIPTS = [
  {
    lang: "en",
    dir: "ltr" as const,
    label: "English (Latin — Plus Jakarta Sans)",
    sample: "Every skill deserves to be seen, even without a degree.",
  },
  {
    lang: "hi",
    dir: "ltr" as const,
    label: "Hindi (Devanagari — Noto Sans Devanagari)",
    sample: "हर कौशल को पहचान मिलनी चाहिए, बिना डिग्री के भी।",
  },
  {
    lang: "as",
    dir: "ltr" as const,
    label: "Assamese / Bengali (Eastern Nagari — Noto Sans Bengali)",
    sample: "প্ৰতিটো দক্ষতাই সন্মান পাব লাগে, ডিগ্ৰী নাথাকিলেও।",
  },
  {
    lang: "ta",
    dir: "ltr" as const,
    label: "Tamil (Noto Sans Tamil)",
    sample: "பட்டம் இல்லாவிட்டாலும் ஒவ்வொரு திறமையும் மதிக்கப்பட வேண்டும்.",
  },
  {
    lang: "te",
    dir: "ltr" as const,
    label: "Telugu (Noto Sans Telugu)",
    sample: "డిగ్రీ లేకపోయినా ప్రతి నైపుణ్యానికి గుర్తింపు ఉండాలి.",
  },
  {
    lang: "ur",
    dir: "rtl" as const,
    label: "Urdu (RTL Layout Verification)",
    sample: "ہر ہنر کو پہچان ملنی چاہیے، چاہے ڈگری نہ ہو۔",
  },
];

const LEDGER_SPECIMEN_ROWS = [
  {
    code: "PILOT-GHY-01",
    zone: "Guwahati Urban, Assam",
    pinRange: "781001–781039",
    commission: "₹0.00",
    status: "Active Dispatch",
    variant: "verified" as const,
  },
  {
    code: "PILOT-SHL-02",
    zone: "Shillong Urban, Meghalaya",
    pinRange: "793001–793022",
    commission: "₹0.00",
    status: "Active Dispatch",
    variant: "verified" as const,
  },
  {
    code: "NAT-PROF-36",
    zone: "All 36 States & Union Territories",
    pinRange: "All valid PINs",
    commission: "₹0.00",
    status: "Profiles & Search",
    variant: "info" as const,
  },
];

export function DesignSystemShowcase() {
  const [selectedTrade, setSelectedTrade] = React.useState("electrical");
  const [availableNow, setAvailableNow] = React.useState(true);
  const [dailyRate, setDailyRate] = React.useState([850]);
  const [retryCount, setRetryCount] = React.useState(0);

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-12 sm:space-y-16">
      {/* Page Header & Theme Switcher */}
      <header className="rounded-md border border-border bg-card p-6 sm:p-8 space-y-6 shadow-sovereign-sm">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-brand-ink leading-tight">
              KAAMSETU Design System &amp; Shared UI Foundation
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Internal visual QA reference for color tokens, light and dark themes, locally hosted Indic typography, minimum 44px touch targets, and reusable interface primitives. Excluded from search indexing.
            </p>
          </div>
          <div className="space-y-1.5 shrink-0">
            <span className="text-xs font-semibold text-muted-foreground block">
              Theme Mode (Persisted)
            </span>
            <ThemeToggle variant="segmented" />
          </div>
        </div>
      </header>

      {/* 1. Color Tokens */}
      <section className="space-y-6" aria-labelledby="ds-colors">
        <div className="space-y-1">
          <h2 id="ds-colors" className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
            Brand &amp; Semantic Color Tokens
          </h2>
          <p className="text-sm text-muted-foreground">
            Preserved daylight anchors paired with forest-slate dark surfaces and WCAG AA/AAA text contrast.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {BRAND_SWATCHES.map((swatch) => (
            <div
              key={swatch.name}
              className="rounded-md border border-border bg-card overflow-hidden shadow-sovereign-sm"
            >
              <div className={`h-20 p-4 flex items-end justify-between ${swatch.swatchClass}`}>
                <span className="font-bold text-sm">{swatch.name}</span>
              </div>
              <div className="p-3.5 space-y-1">
                <div className="text-xs font-mono font-semibold text-brand-ink">
                  {swatch.token}
                </div>
                <div className="text-xs text-muted-foreground">{swatch.note}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {SEMANTIC_SWATCHES.map((item) => (
            <div key={item.name} className={`rounded-sm p-3.5 space-y-1 ${item.cls}`}>
              <div className="text-xs font-bold">{item.name}</div>
              <div className="text-[11px] font-mono opacity-85">{item.token}</div>
            </div>
          ))}
        </div>
      </section>

      <Separator />

      {/* 2. Typography & Regional Scripts */}
      <section className="space-y-6" aria-labelledby="ds-typography">
        <div className="space-y-1">
          <h2 id="ds-typography" className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
            Typography Scale &amp; Regional Scripts
          </h2>
          <p className="text-sm text-muted-foreground">
            Locally bundled Plus Jakarta Sans and Indic Noto Sans webfonts with extra vertical line-height headroom and RTL alignment.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle>Type Hierarchy</CardTitle>
              <CardDescription>Calibrated scale with tabular numerals for wages and identifiers.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <span className="text-xs font-mono text-muted-foreground">Display / 32–40px Bold</span>
                <p className="text-3xl font-bold tracking-tight text-brand-ink leading-tight">
                  Skill Identity
                </p>
              </div>
              <div>
                <span className="text-xs font-mono text-muted-foreground">Section Heading / 24px Bold</span>
                <p className="text-2xl font-bold tracking-tight text-brand-ink">
                  Verified Work Record
                </p>
              </div>
              <div>
                <span className="text-xs font-mono text-muted-foreground">Body / 15px Regular (1.55 leading)</span>
                <p className="text-sm sm:text-base text-foreground leading-relaxed">
                  Workers keep 100% of their earnings with permanent zero platform commission.
                </p>
              </div>
              <div>
                <span className="text-xs font-mono text-muted-foreground">Monospace Tabular Data</span>
                <p className="text-sm font-mono tabular-nums text-brand-ink">
                  ₹0.00 commission · PIN 781001 · +91 98640 00000
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="lg:col-span-7 rounded-md border border-border bg-card divide-y divide-divider">
            {REGIONAL_SCRIPTS.map((script) => (
              <div key={script.lang} className="p-4 sm:p-5 space-y-1.5">
                <div className="text-xs font-mono text-muted-foreground">{script.label}</div>
                <p
                  lang={script.lang}
                  dir={script.dir}
                  className="text-base sm:text-lg font-semibold text-foreground"
                >
                  {script.sample}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Separator />

      {/* 3. Buttons, Badges & Interactive Form Controls */}
      <section className="space-y-6" aria-labelledby="ds-controls">
        <div className="space-y-1">
          <h2 id="ds-controls" className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
            Buttons, Form Controls &amp; Badges
          </h2>
          <p className="text-sm text-muted-foreground">
            Minimum 44px interactive touch height, crisp 1px boundaries, and accessible focus rings.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Button Variants &amp; Sizes</CardTitle>
              <CardDescription>Each action communicates priority without decorative gradients.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="default">Primary Action</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="sand">Sand Accent</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="terracotta">Urgent</Button>
                <Button variant="destructive">Revoke</Button>
                <Button variant="link">Inline link</Button>
              </div>
              <Separator />
              <div className="flex flex-wrap items-center gap-2.5">
                <Button size="sm" variant="outline">Small</Button>
                <Button size="default">Default (44px)</Button>
                <Button size="lg">Large (48px)</Button>
                <Button size="icon" variant="outline" aria-label="Search trades">
                  <Search className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button disabled>Disabled</Button>
              </div>
              <Separator />
              <div className="space-y-2">
                <span className="text-xs font-semibold text-muted-foreground block">
                  Honest Status &amp; Verification Badges
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="default">Registry</Badge>
                  <Badge variant="verified">Class B Active</Badge>
                  <Badge variant="sand">Peer Endorsed</Badge>
                  <Badge variant="sovereign">Master Trade</Badge>
                  <Badge variant="provisional">Self-Declared</Badge>
                  <Badge variant="info">Pilot Scope</Badge>
                  <Badge variant="outline">Outline</Badge>
                  <Badge variant="destructive">Revoked</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <VerifiedPhoneBadge status="sms_verified" size="md" />
                  <VerifiedPhoneBadge status="sandbox_verified" size="md" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Form Inputs, Select &amp; Range Controls</CardTitle>
              <CardDescription>Consistent 44px height with explicit invalid and helper states.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ds-worker-name">Full Name</Label>
                  <Input id="ds-worker-name" placeholder="e.g. Biswajit Das" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ds-trade-select">Primary Trade</Label>
                  <Select
                    id="ds-trade-select"
                    value={selectedTrade}
                    onChange={(e) => setSelectedTrade(e.target.value)}
                  >
                    <option value="electrical">Electrical &amp; Wiring</option>
                    <option value="carpentry">Carpentry &amp; Joinery</option>
                    <option value="plumbing">Plumbing &amp; Pipefitting</option>
                    <option value="masonry">Masonry &amp; Tiling</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ds-pin-error">PIN Code (Error State)</Label>
                <Input
                  id="ds-pin-error"
                  defaultValue="7810"
                  aria-invalid="true"
                  aria-describedby="ds-pin-error-msg"
                />
                <p id="ds-pin-error-msg" className="text-xs text-destructive font-medium">
                  Enter a valid 6-digit Indian PIN code (for example, 781001).
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ds-notes">Work Description</Label>
                <Textarea
                  id="ds-notes"
                  placeholder="Describe your tools, experience, and areas served..."
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-divider">
                <div className="flex items-center gap-3">
                  <Switch
                    id="ds-available-switch"
                    checked={availableNow}
                    onCheckedChange={setAvailableNow}
                  />
                  <Label htmlFor="ds-available-switch" className="cursor-pointer">
                    Available for direct work ({availableNow ? "On" : "Off"})
                  </Label>
                </div>
                <div className="w-full sm:w-44 space-y-1">
                  <div className="flex justify-between text-xs font-mono tabular-nums text-muted-foreground">
                    <span>Daily rate</span>
                    <span className="font-bold text-brand-ink">₹{dailyRate[0]}</span>
                  </div>
                  <Slider
                    value={dailyRate}
                    min={400}
                    max={2000}
                    step={50}
                    aria-label="Estimated daily rate"
                    onValueChange={setDailyRate}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Profile completion</span>
                  <span className="font-mono font-semibold text-brand-ink tabular-nums">75%</span>
                </div>
                <Progress value={75} aria-label="Profile completion progress" />
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      <Separator />

      {/* 4. Overlays, Drawers & Tabs */}
      <section className="space-y-6" aria-labelledby="ds-overlays">
        <div className="space-y-1">
          <h2 id="ds-overlays" className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
            Dialogs, Slide-Over Drawers &amp; Tabs
          </h2>
          <p className="text-sm text-muted-foreground">
            Focus-trapped modal layers with Escape dismissal and calibrated 44px close controls.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Modal Dialog &amp; Drawers</CardTitle>
              <CardDescription>Restrained scrim backdrop without decorative surface blur on content cards.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="outline">
                    <ShieldCheck className="mr-2 h-4 w-4 text-brand-ink" aria-hidden="true" />
                    Open Verification Dialog
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Confirm Skill Profile Publication</DialogTitle>
                    <DialogDescription>
                      Your name, primary trade, and work city will appear in customer search results. Your phone number stays private unless you approve a request.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="rounded-sm border border-border bg-surface-elevated p-3.5 text-xs text-muted-foreground space-y-1">
                    <p className="font-semibold text-foreground">Commission guarantee</p>
                    <p>KAAMSETU charges ₹0.00 commission on worker earnings.</p>
                  </div>
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant="outline">Cancel</Button>
                    </DialogClose>
                    <DialogClose asChild>
                      <Button>Publish Profile</Button>
                    </DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Drawer>
                <DrawerTrigger asChild>
                  <Button variant="outline">
                    <PanelRight className="mr-2 h-4 w-4 text-brand-ink" aria-hidden="true" />
                    Open Side Drawer
                  </Button>
                </DrawerTrigger>
                <DrawerContent side="right">
                  <DrawerHeader>
                    <DrawerTitle>Filter Craft Professionals</DrawerTitle>
                    <DrawerDescription>
                      Narrow results by trade, city, and spoken language.
                    </DrawerDescription>
                  </DrawerHeader>
                  <DrawerBody>
                    <div className="space-y-1.5">
                      <Label htmlFor="ds-drawer-city">Service City</Label>
                      <Select id="ds-drawer-city" defaultValue="guwahati">
                        <option value="guwahati">Guwahati Urban</option>
                        <option value="shillong">Shillong Urban</option>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ds-drawer-lang">Spoken Language</Label>
                      <Select id="ds-drawer-lang" defaultValue="as">
                        <option value="as">Assamese (অসমীয়া)</option>
                        <option value="hi">Hindi (हिन्दी)</option>
                        <option value="bn">Bengali (বাংলা)</option>
                      </Select>
                    </div>
                  </DrawerBody>
                  <DrawerFooter>
                    <DrawerClose asChild>
                      <Button variant="outline">Reset</Button>
                    </DrawerClose>
                    <DrawerClose asChild>
                      <Button>Apply Filters</Button>
                    </DrawerClose>
                  </DrawerFooter>
                </DrawerContent>
              </Drawer>

              <Drawer>
                <DrawerTrigger asChild>
                  <Button variant="outline">
                    <PanelBottom className="mr-2 h-4 w-4 text-brand-ink" aria-hidden="true" />
                    Open Bottom Sheet
                  </Button>
                </DrawerTrigger>
                <DrawerContent side="bottom">
                  <DrawerHeader>
                    <DrawerTitle>Quick Actions</DrawerTitle>
                    <DrawerDescription>
                      Mobile-friendly bottom drawer with safe-area padding.
                    </DrawerDescription>
                  </DrawerHeader>
                  <DrawerBody>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Button variant="outline" className="justify-start">
                        <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
                        Download QR Card Summary
                      </Button>
                      <Button variant="outline" className="justify-start">
                        <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden="true" />
                        Adjust Privacy Controls
                      </Button>
                    </div>
                  </DrawerBody>
                </DrawerContent>
              </Drawer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Accessible Tabs</CardTitle>
              <CardDescription>Keyboard arrow-navigable tablist with clear active surface elevation.</CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="scope">
                <TabsList>
                  <TabsTrigger value="scope">Rollout Scope</TabsTrigger>
                  <TabsTrigger value="privacy">Privacy</TabsTrigger>
                  <TabsTrigger value="motion">Reduced Motion</TabsTrigger>
                </TabsList>
                <TabsContent value="scope" className="rounded-sm border border-border bg-surface-elevated p-4 text-sm text-muted-foreground">
                  Direct booking dispatch runs in Guwahati Urban and Shillong Urban. Digital skill profiles work across all 36 States and Union Territories.
                </TabsContent>
                <TabsContent value="privacy" className="rounded-sm border border-border bg-surface-elevated p-4 text-sm text-muted-foreground">
                  Raw Aadhaar numbers are never stored. Phone verification checks access to a mobile number via OTP and never claims a government background check.
                </TabsContent>
                <TabsContent value="motion" className="rounded-sm border border-border bg-surface-elevated p-4 text-sm text-muted-foreground">
                  All transitions obey <code className="font-mono text-xs text-brand-ink">prefers-reduced-motion: reduce</code> and cap durations at 150–200ms.
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>
      </section>

      <Separator />

      {/* 5. Data Table */}
      <section className="space-y-4" aria-labelledby="ds-table">
        <div className="space-y-1">
          <h2 id="ds-table" className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
            Structured Data Table
          </h2>
          <p className="text-sm text-muted-foreground">
            Horizontal scroll safety on narrow screens, subtle row alternation, and tabular alignment for figures.
          </p>
        </div>

        <Table>
          <TableCaption>
            Authorized Class B rollout parameters and permanent zero-commission ledger policy.
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Authorized Region</TableHead>
              <TableHead>PIN Coverage</TableHead>
              <TableHead className="text-right">Platform Commission</TableHead>
              <TableHead>Operating Mode</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {LEDGER_SPECIMEN_ROWS.map((row) => (
              <TableRow key={row.code}>
                <TableCell className="font-mono text-xs font-semibold text-brand-ink">
                  {row.code}
                </TableCell>
                <TableCell className="font-medium">{row.zone}</TableCell>
                <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                  {row.pinRange}
                </TableCell>
                <TableCell className="text-right font-mono font-bold text-brand-ink tabular-nums">
                  {row.commission}
                </TableCell>
                <TableCell>
                  <Badge variant={row.variant}>{row.status}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <Separator />

      {/* 6. Loading Skeletons, Empty State & Error State */}
      <section className="space-y-6" aria-labelledby="ds-states">
        <div className="space-y-1">
          <h2 id="ds-states" className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
            Loading, Empty &amp; Error States
          </h2>
          <p className="text-sm text-muted-foreground">
            Geometry-matching skeletons, plain-language empty guidance, and actionable error recovery.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-brand-ink">Loading Skeleton</h3>
            <WorkerCardSkeleton />
            <div className="rounded-md border border-border bg-card p-4 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-brand-ink">Empty State</h3>
            <EmptyState
              icon={<Wrench className="h-5 w-5" />}
              title="No matching craftspeople in this area yet"
              description="Try clearing a trade filter or expanding your search across Guwahati Urban and Shillong Urban."
              action={<Button variant="default">Reset Filters</Button>}
            />
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-brand-ink">Error State</h3>
            <ErrorState
              title="Could not load directory results"
              description="The directory service took too long to respond. Check your connection and try loading the list again."
              errorCode={`ERR_DIRECTORY_TIMEOUT${retryCount > 0 ? ` · Retry #${retryCount}` : ""}`}
              onRetry={() => setRetryCount((c) => c + 1)}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
