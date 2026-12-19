import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  conversationLimit, readConversation, saveConversation,
  type Answer, type ChangeRequest, type Turn,
} from '../api/assistantConversation.ts';
import api, { getApiErrorMessage } from '../api/api.ts';
import { useConfirm } from '../context/ConfirmContext.tsx';
import type { Doctor } from '../types/index.ts';
import { Icon } from './Icons.tsx';
import type { PaymentMethod, VisitType } from './BookingFields.tsx';
import '../styles/patient-assistant.css';

type Translate = (en: string, bn: string) => string;
type SlotOptions = { doctor: Doctor; eligible_visit_types: VisitType[]; gateway_enabled: boolean };
type Review = { token: string; doctor: string; date: string; start: string; end: string; fee: number; consultation_time_12h: string | null };

function visitName(visit: VisitType, t: Translate) {
  return { first: t('First visit', 'প্রথম ভিজিট'), followup: t('Follow-up', 'ফলো-আপ'), report: t('Report review', 'রিপোর্ট পর্যালোচনা') }[visit];
}

function paymentName(payment: PaymentMethod, t: Translate) {
  return payment === 'cash' ? t('Reception counter', 'রিসেপশন কাউন্টার') : t('Online', 'অনলাইন');
}

function AssistantBooking({ slot, t, onClose, onBooked }: {
  slot: string;
  t: Translate;
  onClose: () => void;
  onBooked: (answer: Answer) => void;
}) {
  const { confirm } = useConfirm();
  const [options, setOptions] = useState<SlotOptions>();
  const [visit, setVisit] = useState<VisitType>('first');
  const [payment, setPayment] = useState<PaymentMethod | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController>(null);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    api.get<SlotOptions>(`/catalog/slots/${slot}`, { signal: request.signal }).then(({ data }) => {
      setOptions(data);
      setPayment(data.doctor.accepted_payment_methods.find((method) => method === 'cash' || data.gateway_enabled) ?? '');
    }).catch((err: unknown) => {
      if (!request.signal.aborted) setError(getApiErrorMessage(err, 'This consultation is unavailable.'));
    });
    return () => request.abort();
  }, [slot]);

  async function reviewBooking(event: FormEvent) {
    event.preventDefault();
    const signal = controller.current?.signal;
    if (!payment || busy || signal?.aborted) return;
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post<Review>('/assistant/bookings/review', { slot, visit, payment }, { signal });
      const accepted = await confirm({
        title: t('Confirm your appointment', 'অ্যাপয়েন্টমেন্ট নিশ্চিত করুন'),
        message: `${data.doctor} · ${data.date} · ${data.consultation_time_12h ?? `${data.start}–${data.end}`} · ${visitName(visit, t)} · ৳${data.fee} · ${paymentName(payment, t)}`,
        confirmText: t('Reserve appointment', 'অ্যাপয়েন্টমেন্ট বুক করুন'),
        cancelText: t('Go back', 'ফিরে যান'),
      });
      if (!accepted || signal?.aborted) return;
      const { data: receipt } = await api.post<{ id: string; reference: string; status: string; consultation_time_12h: string | null }>(
        '/assistant/bookings/confirm', { token: data.token, confirmed: true }, { signal },
      );
      if (signal?.aborted) return;
      const pending = receipt.status === 'pending';
      const result = pending
          ? t(`Appointment ${receipt.reference} is reserved and awaiting payment.`, `অ্যাপয়েন্টমেন্ট ${receipt.reference} বুক হয়েছে। পেমেন্টের অপেক্ষায়।`)
          : t(`Appointment ${receipt.reference} is confirmed.`, `অ্যাপয়েন্টমেন্ট ${receipt.reference} নিশ্চিত হয়েছে।`);
      onBooked({
        text: receipt.consultation_time_12h
          ? `${result} ${t('Consultation time', 'পরামর্শের সময়')} · ${receipt.consultation_time_12h}` : result,
        links: [{ href: `/appointments/${receipt.id}`, label: payment === 'online' ? t('Open appointment to pay', 'পেমেন্ট করতে অ্যাপয়েন্টমেন্ট খুলুন') : t('View appointment', 'অ্যাপয়েন্টমেন্ট দেখুন') }],
      });
    } catch (err) {
      if (!signal?.aborted) setError(getApiErrorMessage(err, t('Could not complete the booking.', 'বুকিং সম্পন্ন করা যায়নি।')));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  return (
    <form className="assistant-booking" onSubmit={reviewBooking} aria-label={t('Review a booking', 'বুকিং পর্যালোচনা')}>
      <div className="assistant-booking-head">
        <strong>{options?.doctor.full_doctor_title || t('Booking details', 'বুকিংয়ের বিস্তারিত')}</strong>
        <button type="button" className="assistant-back" disabled={busy} onClick={onClose}>{t('Back to conversation', 'কথোপকথনে ফিরুন')}</button>
      </div>
      {error && <p className="assistant-error" role="alert">{error}</p>}
      {!options && !error && <p role="status">{t('Loading booking options…', 'বুকিংয়ের তথ্য লোড হচ্ছে…')}</p>}
      {options && <>
        <div className="assistant-booking-fields">
          <label>{t('Visit type', 'ভিজিটের ধরন')}
            <select value={visit} disabled={busy} onChange={(event) => setVisit(event.target.value as VisitType)}>
              {options.eligible_visit_types.map((item) => <option key={item} value={item}>{visitName(item, t)}</option>)}
            </select>
          </label>
          <label>{t('Payment method', 'পেমেন্ট পদ্ধতি')}
            <select value={payment} required disabled={busy} onChange={(event) => setPayment(event.target.value as PaymentMethod)}>
              <option value="" disabled>{t('Select payment', 'পেমেন্ট বেছে নিন')}</option>
              {options.doctor.accepted_payment_methods.filter((item) => item === 'cash' || options.gateway_enabled)
                .map((item) => <option key={item} value={item}>{paymentName(item, t)}</option>)}
            </select>
          </label>
        </div>
        <button className="assistant-primary" disabled={busy || !payment}>{busy ? t('Please wait…', 'অপেক্ষা করুন…') : t('Review appointment', 'অ্যাপয়েন্টমেন্ট পর্যালোচনা')}</button>
      </>}
    </form>
  );
}

function AppointmentChange({ change, t, onClose, onSent }: {
  change: ChangeRequest;
  t: Translate;
  onClose: () => void;
  onSent: (answer: Answer) => void;
}) {
  const { confirm } = useConfirm();
  const [category, setCategory] = useState(change.category);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController>(null);
  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    return () => request.abort();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const signal = controller.current?.signal;
    if (busy || !reason.trim() || signal?.aborted) return;
    setBusy(true);
    setError('');
    const cancel = category === 'cancel_appointment';
    const subject = cancel ? 'Appointment cancellation request' : 'Appointment reschedule request';
    try {
      const accepted = await confirm({
        title: cancel ? t('Send cancellation request?', 'বাতিলের অনুরোধ পাঠাবেন?') : t('Send reschedule request?', 'সময় পরিবর্তনের অনুরোধ পাঠাবেন?'),
        message: `${change.title} · ${t('Hospital staff will review your request.', 'হাসপাতালের কর্মীরা আপনার অনুরোধ পর্যালোচনা করবেন।')}`,
        confirmText: t('Send request', 'অনুরোধ পাঠান'),
        cancelText: t('Go back', 'ফিরে যান'),
      });
      if (!accepted || signal?.aborted) return;
      const { data } = await api.post<{ complaint: { id: number; display_code: string } }>('/complaints',
        { appointment_id: change.id, category, subject, message: reason.trim() }, { signal });
      if (signal?.aborted) return;
      onSent({
        text: t(`Request ${data.complaint.display_code} was submitted for staff review.`, `অনুরোধ ${data.complaint.display_code} কর্মীদের পর্যালোচনার জন্য জমা হয়েছে।`),
        links: [{ href: `/complaints/${data.complaint.id}`, label: t('Track request', 'অনুরোধের অবস্থা দেখুন') }],
      });
    } catch (err) {
      if (!signal?.aborted) setError(getApiErrorMessage(err, t('Could not submit the request.', 'অনুরোধ জমা দেওয়া যায়নি।')));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  return (
    <form className="assistant-booking assistant-change" onSubmit={submit}>
      <div className="assistant-booking-head"><strong>{change.title}</strong><button type="button" className="assistant-back" disabled={busy}
        onClick={onClose}>{t('Back to conversation', 'কথোপকথনে ফিরুন')}</button></div>
      {error && <p className="assistant-error" role="alert">{error}</p>}
      <label>{t('Request type', 'অনুরোধের ধরন')}
        <select value={category} disabled={busy} onChange={(event) => setCategory(event.target.value as ChangeRequest['category'])}>
          <option value="cancel_appointment">{t('Cancellation', 'বাতিল')}</option>
          <option value="reschedule">{t('Reschedule', 'সময় পরিবর্তন')}</option>
        </select>
      </label>
      <label>{t('Reason or preferred new time', 'কারণ বা পছন্দের নতুন সময়')}
        <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={600} rows={2} disabled={busy} required />
      </label>
      <button className="assistant-primary" disabled={busy || !reason.trim()}>{t('Review request', 'অনুরোধ পর্যালোচনা')}</button>
    </form>
  );
}

export default function PatientAssistant({ signedIn, scope }: { signedIn: boolean; scope: string }) {
  const { confirm } = useConfirm();
  const [open, setOpen] = useState(false);
  const [conversation, setConversation] = useState(() => readConversation(scope));
  const { turns, preferred } = conversation;
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [slot, setSlot] = useState<string>();
  const [change, setChange] = useState<ChangeRequest>();
  const request = useRef<AbortController>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const language = preferred ?? turns.at(-1)?.language ?? 'en';
  const t: Translate = (en, bn) => language === 'bn' ? bn : en;
  const canClear = Boolean(turns.length || draft || slot || change);

  useEffect(() => saveConversation(scope, conversation), [scope, conversation]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!open) {
      if (restoreFocus.current) launcher.current?.focus();
      restoreFocus.current = false;
      return;
    }
    input.current?.focus();
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.getElementById('gh-confirm-title')) return;
      restoreFocus.current = true;
      setOpen(false);
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [open]);
  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [open, turns, busy, error]);

  function close() {
    restoreFocus.current = true;
    setOpen(false);
  }

  function appendTurn(turn: Turn) {
    setConversation((current) => ({ ...current, turns: [...current.turns, turn].slice(-conversationLimit) }));
  }

  async function clearConversation() {
    if (!canClear || !await confirm({
      title: t('Clear conversation?', 'কথোপকথন মুছে ফেলবেন?'),
      message: t('This will delete the messages saved in this tab.', 'এই ট্যাবে সংরক্ষিত বার্তাগুলো মুছে যাবে।'),
      confirmText: t('Clear conversation', 'কথোপকথন মুছুন'),
      cancelText: t('Cancel', 'ফিরে যান'),
      type: 'danger',
    })) return;
    request.current?.abort();
    request.current = null;
    setConversation({ turns: [], preferred });
    setDraft('');
    setError('');
    setBusy(false);
    setSlot(undefined);
    setChange(undefined);
    input.current?.focus();
  }

  async function send(message: string) {
    const content = message.trim();
    if (!content || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const previous = turns.at(-1);
    const retry = previous?.role === 'user' && previous.text === content;
    const history = (retry ? turns.slice(0, -1) : turns).slice(-6).map((turn) => ({
      role: turn.role,
      content: turn.text.slice(0, 480),
    }));
    const focus = turns.slice().reverse().find((turn) => turn.role === 'assistant' && turn.focus)?.focus;
    const messageLanguage = preferred ?? (/\p{Script=Bengali}/u.test(content) ? 'bn' : 'en');
    if (!retry) appendTurn({ role: 'user', text: content, language: messageLanguage });
    setDraft('');
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post<Answer>('/assistant/chat', { message: content, history, focus, language: preferred }, { signal: controller.signal });
      if (!controller.signal.aborted) appendTurn({ ...data, role: 'assistant', language: data.language ?? messageLanguage });
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(messageLanguage === 'bn' ? 'এই মুহূর্তে উত্তর দেওয়া যাচ্ছে না। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : getApiErrorMessage(err, 'The assistant is temporarily unavailable. Please try again.'));
        setDraft((previous) => previous || content);
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return createPortal(
    <div className="patient-assistant" lang={language}>
      <button ref={launcher} type="button" className="assistant-launch" onClick={() => setOpen(true)} hidden={open}
        aria-haspopup="dialog" aria-expanded={open} aria-controls="patient-assistant-panel">
        <span className="assistant-launch-mark"><Icon id="ic-chat" /></span>
        <span lang="en">Green Hospital AI</span>
      </button>
      <section id="patient-assistant-panel" className="assistant-panel" role="dialog" aria-labelledby="assistant-title" hidden={!open}>
        <header className="assistant-header">
          <span className="assistant-avatar"><Icon id="ic-chat" /></span>
          <h2 id="assistant-title" lang="en">Green Hospital AI</h2>
          <div className="assistant-controls">
            <button type="button" className="assistant-language"
              onClick={() => setConversation((current) => ({ ...current, preferred: language === 'en' ? 'bn' : 'en' }))}
              aria-label={t('Switch to Bangla', 'ইংরেজিতে পরিবর্তন করুন')} lang={t('bn', 'en')}>{t('বাংলা', 'English')}</button>
            <button type="button" className="assistant-icon" title={t('Clear conversation', 'কথোপকথন মুছুন')}
              aria-label={t('Clear conversation', 'কথোপকথন মুছুন')} disabled={!canClear} onClick={() => void clearConversation()}>
              <Icon id="ic-trash" />
            </button>
            <button type="button" className="assistant-icon" aria-label={t('Close conversation', 'কথোপকথন বন্ধ করুন')} onClick={close}><Icon id="ic-x" /></button>
          </div>
        </header>
        <div ref={transcript} className="assistant-transcript" role="log" aria-label={t('Conversation', 'কথোপকথন')} aria-live="polite" tabIndex={0}>
          {!turns.length && <div className="assistant-empty">
            <h3>{t('How can we help?', 'কীভাবে সাহায্য করতে পারি?')}</h3>
            <p>{signedIn
              ? t('Find a doctor, check available appointments, or get help with an existing booking.', 'চিকিৎসক খুঁজুন, খালি সময় দেখুন বা আপনার বুকিং নিয়ে সহায়তা নিন।')
              : t('Find a doctor, check appointment availability, or ask about hospital services.', 'চিকিৎসক খুঁজুন, খালি সময় দেখুন বা হাসপাতালের সেবা সম্পর্কে জানুন।')}</p>
          </div>}
          {turns.map((turn, index) => (
            <div key={index} className={`assistant-turn assistant-turn-${turn.role}`} lang={turn.language}>
              <div className={`assistant-bubble assistant-bubble-${turn.role === 'user' ? 'user' : 'ai'}`}>{turn.text}</div>
              {turn.cards?.map((card, cardIndex) => (
                <article className="assistant-card" key={cardIndex}>
                  <strong>{card.title}</strong>
                  {card.lines.map((line, lineIndex) => <p key={lineIndex}>{line}</p>)}
                  <div className="assistant-links">
                    {card.slot && <button type="button" disabled={Boolean(slot || change)} onClick={() => setSlot(card.slot)}>{t('Book this time', 'এই সময় বুক করুন')}</button>}
                    {card.request && <button type="button" disabled={Boolean(slot || change)} onClick={() => {
                      if (card.request) setChange({ ...card.request, title: card.title });
                    }}>{t('Request a change', 'পরিবর্তনের অনুরোধ করুন')}</button>}
                    {card.href && <Link to={card.href} onClick={() => setOpen(false)}>{card.href.startsWith('/login') ? t('Sign in to book', 'বুক করতে লগইন করুন') : t('View details', 'বিস্তারিত দেখুন')}</Link>}
                    {card.doctor && card.href?.startsWith('/doctors/') && <button type="button" disabled={busy}
                      onClick={() => void send(t(`Show available times for ${card.doctor}`, `${card.doctor}-এর খালি সময় দেখান`))}>{t('Available times', 'খালি সময়')}</button>}
                  </div>
                </article>
              ))}
              {!!turn.links?.length && <div className="assistant-links">
                {turn.links.map((link) => <Link key={link.href} to={link.href} onClick={() => setOpen(false)}>{link.label} <Icon id="ic-arrow" /></Link>)}
              </div>}
            </div>
          ))}
          {busy && <div className="assistant-bubble assistant-bubble-ai">{t('Checking hospital information…', 'হাসপাতালের তথ্য খোঁজা হচ্ছে…')}</div>}
          {error && <div className="assistant-error" role="alert">{error} <Link to="/contact" onClick={() => setOpen(false)}>{t('Contact the hospital', 'হাসপাতালে যোগাযোগ করুন')}</Link></div>}
        </div>
        {signedIn && slot && <AssistantBooking key={slot} slot={slot} t={t} onClose={() => setSlot(undefined)} onBooked={(answer) => {
          appendTurn({ ...answer, role: 'assistant', language });
          setSlot(undefined);
          window.dispatchEvent(new Event('gh:appointment-booked'));
          input.current?.focus();
        }} />}
        {signedIn && change && <AppointmentChange key={change.id} change={change} t={t} onClose={() => setChange(undefined)} onSent={(answer) => {
          appendTurn({ ...answer, role: 'assistant', language });
          setChange(undefined);
          input.current?.focus();
        }} />}
        <form className="assistant-composer" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
          <textarea ref={input} rows={1} value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={700}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send(draft);
              }
            }}
            aria-label={t('Your message', 'আপনার বার্তা')} placeholder={t('Type your question…', 'আপনার প্রশ্ন লিখুন…')} />
          <button className="assistant-primary" type="submit" disabled={busy || !draft.trim()} aria-label={t('Send message', 'বার্তা পাঠান')}><Icon id="ic-send" /></button>
        </form>
      </section>
    </div>,
    document.body,
  );
}
