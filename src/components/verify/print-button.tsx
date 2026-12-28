"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Printer } from "lucide-react";

export function PrintCredentialButton() {
  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <Button
      variant="outline"
      onClick={handlePrint}
      className="w-full sm:w-auto text-xs h-11 px-5"
    >
      <Printer className="w-4 h-4 mr-2" aria-hidden="true" />
      Print Skill Card
    </Button>
  );
}
