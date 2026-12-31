'use client';

import { useState, useCallback } from 'react';
import type { RecipientRow, ContactType } from '@/lib/types';

interface UseRecipientsReturn {
  recipients:     RecipientRow[];
  fileName:       string | null;
  contactType:    ContactType | '';
  setRecipients:  (rows: RecipientRow[], fileName: string) => void;
  setContactType: (type: ContactType | '') => void;
  clearRecipients: () => void;
  count: number;
}

export function useRecipients(): UseRecipientsReturn {
  const [recipients,    setRecipientsState] = useState<RecipientRow[]>([]);
  const [fileName,      setFileName]        = useState<string | null>(null);
  const [contactType,   setContactTypeState] = useState<ContactType | ''>('');

  const setRecipients = useCallback((rows: RecipientRow[], name: string) => {
    setRecipientsState(rows);
    setFileName(name);
  }, []);

  const setContactType = useCallback((type: ContactType | '') => {
    setContactTypeState(type);
  }, []);

  const clearRecipients = useCallback(() => {
    setRecipientsState([]);
    setFileName(null);
  }, []);

  return {
    recipients,
    fileName,
    contactType,
    setRecipients,
    setContactType,
    clearRecipients,
    count: recipients.length,
  };
}
