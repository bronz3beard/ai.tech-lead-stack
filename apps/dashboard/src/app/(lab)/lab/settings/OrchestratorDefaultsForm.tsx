'use client';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  RESPONSIBILITIES,
  Responsibility,
  getModelOptions,
} from '@zenithfoundry/tech-lead-stack/ai/model-routing-schema';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

type ModelRouting = Record<Responsibility, string>;

interface KeysStatus {
  anthropic: boolean;
  gemini: boolean;
  openai: boolean;
  jules: boolean;
}

const RESPONSIBILITY_LABELS: Record<Responsibility, string> = {
  planner: 'Planner Agent Model',
  implementer: 'Implementer Agent Model',
  auditor: 'Auditor Agent Model',
  adjudicator: 'Adjudicator Agent Model',
};

const PROVIDER_NAMES: Record<string, string> = {
  anthropic: 'Anthropic',
  gemini: 'Gemini',
  openai: 'OpenAI',
  jules: 'Jules',
};

const withBlanks = (saved?: Partial<ModelRouting>): ModelRouting => ({
  planner: saved?.planner || '',
  implementer: saved?.implementer || '',
  auditor: saved?.auditor || '',
  adjudicator: saved?.adjudicator || '',
});

/** The models your own runs in the web app use, unless a project overrides them. */
export default function OrchestratorDefaultsForm() {
  const [modelRouting, setModelRouting] = useState(withBlanks);
  const [keysStatus, setKeysStatus] = useState<KeysStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const modelOptions = getModelOptions();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [routingRes, keysRes] = await Promise.all([
          fetch('/api/settings/model-routing'),
          fetch('/api/settings/keys-status'),
        ]);
        if (routingRes.ok) {
          setModelRouting(withBlanks((await routingRes.json()).modelRouting));
        }
        if (keysRes.ok) setKeysStatus(await keysRes.json());
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await fetch('/api/settings/model-routing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modelRouting }),
      });
    } catch (e) {
      console.error(e);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader>
        <CardTitle>Orchestrator Defaults</CardTitle>
        <CardDescription className="text-zinc-400">
          Select your preferred models for AI workflows. Overrides system
          defaults.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-6">
          <div className="grid grid-cols-2 gap-4">
            {RESPONSIBILITIES.map((role) => {
              const selectedVal = modelRouting[role];
              const selectedOpt = modelOptions.find(
                (o) => o.value === selectedVal
              );
              const isKeyMissing =
                selectedOpt?.keySlot &&
                keysStatus &&
                keysStatus[selectedOpt.keySlot] === false;

              return (
                <div key={role} className="space-y-2">
                  <Label className="text-zinc-300 flex-col items-stretch">
                    {RESPONSIBILITY_LABELS[role]}
                    <Select
                      value={selectedVal}
                      onChange={(val) =>
                        setModelRouting((prev) => ({ ...prev, [role]: val }))
                      }
                      options={modelOptions}
                    />
                  </Label>
                  {isKeyMissing && selectedOpt?.keySlot && (
                    <p className="text-xs text-amber-400 mt-1">
                      No{' '}
                      {PROVIDER_NAMES[selectedOpt.keySlot] ||
                        selectedOpt.keySlot}{' '}
                      key — add one in the API Keys tab
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <Button
            type="submit"
            disabled={isSaving}
            className="bg-blue-600 hover:bg-blue-700"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : null}
            Save Changes
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
