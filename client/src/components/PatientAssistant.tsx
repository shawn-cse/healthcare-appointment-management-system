import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import api, { getApiErrorMessage } from '../api/api.ts';
import { useConfirm } from '../context/ConfirmContext.tsx';
import type { Doctor } from '../types/index.ts';
import { Icon } from './Icons.tsx';
import type { PaymentMethod, VisitType } from './BookingFields.tsx';
import '../styles/patient-assistant.css';

type Language = 'en' | 'bn';
type Translate = (en: string, bn: string) => string;
type ChangeRequest = { id: string; category: 'cancel_appointment' | 'reschedule'; title: string };
type Card = { title: string; lines: string[]; href?: string; slot?: string; doctor?: string; request?: Omit<ChangeRequest, 'title'> };
type Answer = { text: string; cards?: Card[]; links?: { href: string; label: string }[]; language?: Language; focus?: string };
type Turn = Answer & { role: 'user' | 'assistant' };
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
        <button type="button" className="assistant-icon" disabled={busy} onClick={onClose} aria-label={t('Close booking form', 'বুকিং ফর্ম বন্ধ করুন')}><Icon id="ic-x" /></button>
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
      <div className="assistant-booking-head"><strong>{change.title}</strong><button type="button" className="assistant-icon" disabled={busy}
        onClick={onClose} aria-label={t('Close request form', 'অনুরোধের ফর্ম বন্ধ করুন')}><Icon id="ic-x" /></button></div>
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

export default function PatientAssistant({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const [preferred, setPreferred] = useState<Language>();
  const [lastLanguage, setLastLanguage] = useState<Language>('en');
  const [focus, setFocus] = useState<string>();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [slot, setSlot] = useState<string>();
  const [change, setChange] = useState<ChangeRequest>();
  const request = useRef<AbortController>(null);
  const input = useRef<HTMLInputElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const language = preferred ?? lastLanguage;
  const t: Translate = (en, bn) => language === 'bn' ? bn : en;
  const examples = [
    t('What is the hospital hotline?', 'হাসপাতালের হটলাইন নম্বর কত?'),
    t('Find a cardiologist', 'একজন হৃদরোগ বিশেষজ্ঞ খুঁজুন'),
    signedIn ? t('Show my upcoming appointments', 'আমার পরবর্তী অ্যাপয়েন্টমেন্ট দেখান') : t('When is the outpatient clinic open?', 'বহির্বিভাগ কখন খোলা থাকে?'),
  ];

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.getElementById('gh-confirm-title')) return;
      setOpen(false);
      launcher.current?.focus();
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [open]);
  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [open, turns, busy, error]);

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  async function send(message: string) {
    const content = message.trim();
    if (!content || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const history = turns.slice(-4).map((turn) => ({
      role: turn.role,
      content: turn.text.slice(0, 300),
    }));
    setTurns((previous) => [...previous.slice(-39), { role: 'user', text: content }]);
    setDraft('');
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post<Answer>('/assistant/chat', { message: content, history, focus, language: preferred }, { signal: controller.signal });
      setLastLanguage(data.language ?? language);
      if (data.focus) setFocus(data.focus);
      setTurns((previous) => [...previous, { ...data, role: 'assistant' }]);
    } catch (err) {
      if (!controller.signal.aborted) {
        const bn = preferred === 'bn' || (!preferred && /\p{Script=Bengali}/u.test(content));
        setLastLanguage(bn ? 'bn' : 'en');
        setError(bn ? 'সহায়কটি এখন উত্তর দিতে পারছে না। আবার চেষ্টা করুন অথবা হাসপাতালের সঙ্গে যোগাযোগ করুন।'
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
      <button ref={launcher} type="button" className="assistant-launch" onClick={() => open ? close() : setOpen(true)}
        aria-expanded={open} aria-controls="patient-assistant-panel">
        <Icon id={open ? 'ic-x' : 'ic-chat'} />
        <span>{t('Ask Green Hospital', 'গ্রিন হাসপাতালকে জিজ্ঞাসা করুন')}</span>
      </button>
      <section id="patient-assistant-panel" className="assistant-panel" role="dialog" aria-labelledby="assistant-title" hidden={!open}>
        <header className="assistant-header">
          <span className="assistant-avatar"><Icon id="ic-chat" /></span>
          <div><h2 id="assistant-title">{t('Green Hospital Assistant', 'গ্রিন হাসপাতাল সহায়ক')}</h2><p>{t('Local AI · English & বাংলা', 'লোকাল এআই · বাংলা ও ইংরেজি')}</p></div>
          <button type="button" className="assistant-language" onClick={() => setPreferred(language === 'en' ? 'bn' : 'en')}
            aria-label={t('Switch to Bangla', 'ইংরেজিতে পরিবর্তন করুন')}>{t('বাংলা', 'English')}</button>
          <button type="button" className="assistant-icon" aria-label={t('Close assistant', 'সহায়ক বন্ধ করুন')} onClick={close}><Icon id="ic-x" /></button>
        </header>
        <div ref={transcript} className="assistant-transcript" role="log" aria-label={t('Conversation', 'কথোপকথন')} aria-live="polite" tabIndex={0}>
          <div className="assistant-bubble assistant-bubble-ai">{t('Ask me about doctors, consultation fees, available visits, or contacting the hospital.', 'চিকিৎসক, পরামর্শের ফি, খালি সময় বা হাসপাতালের যোগাযোগ সম্পর্কে জিজ্ঞাসা করুন।')}</div>
          {!turns.length && <div className="assistant-examples">
            {examples.map((example) => <button key={example} type="button" onClick={() => void send(example)}>{example}</button>)}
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
                    {card.href && <Link to={card.href} onClick={close}>{card.href.startsWith('/login') ? t('Sign in to book', 'বুক করতে লগইন করুন') : t('Open details', 'বিস্তারিত দেখুন')}</Link>}
                    {card.doctor && card.href?.startsWith('/doctors/') && <button type="button" disabled={busy}
                      onClick={() => void send(t(`Show available times for ${card.doctor}`, `${card.doctor}-এর খালি সময় দেখান`))}>{t('Available times', 'খালি সময়')}</button>}
                  </div>
                </article>
              ))}
              {!!turn.links?.length && <div className="assistant-links">
                {turn.links.map((link) => <Link key={link.href} to={link.href} onClick={close}>{link.label} <Icon id="ic-arrow" /></Link>)}
              </div>}
            </div>
          ))}
          {busy && <div className="assistant-bubble assistant-bubble-ai" role="status">{t('Checking hospital information…', 'হাসপাতালের তথ্য খোঁজা হচ্ছে…')}</div>}
          {error && <div className="assistant-error" role="alert">{error} <Link to="/contact" onClick={close}>{t('Contact the hospital', 'হাসপাতালে যোগাযোগ করুন')}</Link></div>}
        </div>
        {signedIn && slot && <AssistantBooking key={slot} slot={slot} t={t} onClose={() => setSlot(undefined)} onBooked={(answer) => {
          setTurns((previous) => [...previous, { ...answer, role: 'assistant' }]);
          setSlot(undefined);
          window.dispatchEvent(new Event('gh:appointment-booked'));
          input.current?.focus();
        }} />}
        {signedIn && change && <AppointmentChange key={change.id} change={change} t={t} onClose={() => setChange(undefined)} onSent={(answer) => {
          setTurns((previous) => [...previous, { ...answer, role: 'assistant' }]);
          setChange(undefined);
          input.current?.focus();
        }} />}
        <form className="assistant-composer" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
          <input ref={input} value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={700}
            aria-label={t('Your message', 'আপনার বার্তা')} placeholder={t('Ask about Green Hospital…', 'গ্রিন হাসপাতাল সম্পর্কে লিখুন…')} />
          <button className="assistant-primary" type="submit" disabled={busy || !draft.trim()} aria-label={t('Send message', 'বার্তা পাঠান')}><Icon id="ic-arrow" /></button>
        </form>
      </section>
    </div>,
    document.body,
  );
}
