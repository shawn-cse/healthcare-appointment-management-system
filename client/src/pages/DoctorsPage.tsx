import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import api from '../api/api.ts';
import { Icon } from '../components/Icons.tsx';
import { LoadingScreen } from '../components/UI.tsx';
import type { Department, Doctor } from '../types/index.ts';
import '../styles/doctor-directory.css';

export default function DoctorsPage() {
  const { pathname, search } = useLocation();
  const returnTo = pathname + search;
  const [searchParams, setSearchParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const [selectedDepts, setSelectedDepts] = useState<string[]>(() =>
    searchParams.getAll('department').filter(Boolean)
  );
  const [genderMale, setGenderMale] = useState(() => searchParams.get('gender') === 'male');
  const [genderFemale, setGenderFemale] = useState(() => searchParams.get('gender') === 'female');
  const lastSyncedSearchRef = useRef(searchParams.toString());

  const loadDirectory = useCallback((initial = false) => {
    api
      .get<{ doctors: Doctor[]; departments: Department[]; total_doctors_count: number }>(
        '/catalog/doctors'
      )
      .then((res) => {
        setDoctors(res.data.doctors || []);
        setDepartments(res.data.departments || []);
        setTotalCount(res.data.total_doctors_count || 0);
      })
      .finally(() => {
        if (initial) setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadDirectory(true);
    const onFocus = () => loadDirectory(false);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadDirectory]);

  useEffect(() => {
    const incoming = searchParams.toString();
    if (incoming === lastSyncedSearchRef.current) return;
    lastSyncedSearchRef.current = incoming;
    setQuery(searchParams.get('q') || '');
    setSelectedDepts(searchParams.getAll('department').filter(Boolean));
    const gender = searchParams.get('gender');
    setGenderMale(gender === 'male');
    setGenderFemale(gender === 'female');
  }, [searchParams]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    selectedDepts.forEach((d) => params.append('department', d));
    if (genderMale && !genderFemale) params.set('gender', 'male');
    else if (genderFemale && !genderMale) params.set('gender', 'female');
    const nextSearch = params.toString();
    if (nextSearch === lastSyncedSearchRef.current) return;
    lastSyncedSearchRef.current = nextSearch;
    setSearchParams(params, { replace: true });
  }, [query, selectedDepts, genderMale, genderFemale, setSearchParams]);

  const filteredDoctors = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const targetGender =
      genderMale && !genderFemale ? 'male' : genderFemale && !genderMale ? 'female' : 'all';

    return doctors.filter((d) => {
      if (selectedDepts.length > 0 && !selectedDepts.includes(String(d.department_id))) {
        return false;
      }
      if (targetGender !== 'all' && d.gender !== targetGender) {
        return false;
      }
      if (terms.length > 0) {
        const haystack = [
          d.full_doctor_title,
          d.name,
          d.first_name,
          d.last_name,
          d.department?.name,
          d.qualifications,
          d.professional_experience,
          d.active_room,
          d.chamber?.room_number,
          d.chamber?.name,
          d.chamber?.building,
          d.designation,
          d.institute,
          d.registration_number,
          d.bmdc_display,
          d.assigned_receptionist_name,
          d.assigned_days_text,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!terms.every((t) => haystack.includes(t))) return false;
      }
      return true;
    });
  }, [doctors, query, selectedDepts, genderMale, genderFemale]);

  const toggleDept = (id: string) => {
    setSelectedDepts((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const resetAll = () => {
    setQuery('');
    setSelectedDepts([]);
    setGenderMale(false);
    setGenderFemale(false);
  };

  return (
    <>
      <div className="doctor-directory-container container">
        <div className="directory-header-bar">
          <div>
            <h1 className="directory-title">Find Doctors</h1>
          </div>
        </div>

        <div className="directory-layout">
          <aside className="directory-sidebar">
            <div className="filter-panel panel">
              <div className="filter-header">
                <div className="filter-title">
                  <Icon id="ic-filter" />
                  <h3>Search &amp; Filters</h3>
                </div>
                <button type="button" className="filter-reset-link" onClick={resetAll}>
                  Reset All
                </button>
              </div>

              <form className="directory-filter-form" onSubmit={(e) => e.preventDefault()}>
                <div className="filter-group">
                  <div className="filter-label-row">
                    <label htmlFor="left-doctor-search-input" className="filter-group-title">
                      Search Doctor
                    </label>
                    {query && (
                      <button
                        type="button"
                        className="quick-clear-link"
                        onClick={() => {
                          setQuery('');
                          searchInputRef.current?.focus();
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="filter-search-box">
                    <Icon id="ic-search" className="icon search-icon" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      id="left-doctor-search-input"
                      className="filter-search-input"
                      placeholder="Search doctor name, specialty, room..."
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      autoComplete="off"
                    />
                    {query && (
                      <button
                        type="button"
                        className="clear-search-btn"
                        title="Clear search"
                        onClick={() => {
                          setQuery('');
                          searchInputRef.current?.focus();
                        }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                <div className="filter-group">
                  <div className="filter-label-row">
                    <label className="filter-group-title">Specialty Department</label>
                    {selectedDepts.length > 0 && (
                      <button
                        type="button"
                        className="quick-clear-link"
                        onClick={() => setSelectedDepts([])}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="dept-checkbox-list">
                    {departments.map((dep) => {
                      const depId = String(dep.id);
                      return (
                        <label key={dep.id} className="filter-check-row">
                          <input
                            type="checkbox"
                            className="dept-check-input"
                            checked={selectedDepts.includes(depId)}
                            onChange={() => toggleDept(depId)}
                          />
                          <span className="custom-check-box">
                            <svg className="check-tick-icon" viewBox="0 0 16 16">
                              <path
                                d="M3.5 8.5L6.5 11.5L12.5 4.5"
                                fill="none"
                                stroke="#ffffff"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </span>
                          <span className="check-label-text">{dep.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="filter-group">
                  <label className="filter-group-title">Doctor Gender</label>
                  <div className="gender-checkbox-list">
                    <label className="filter-check-row">
                      <input
                        type="checkbox"
                        className="gender-check-input"
                        checked={genderMale}
                        onChange={(e) => setGenderMale(e.target.checked)}
                      />
                      <span className="custom-check-box">
                        <svg className="check-tick-icon" viewBox="0 0 16 16">
                          <path
                            d="M3.5 8.5L6.5 11.5L12.5 4.5"
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                      <span className="check-label-text">Male</span>
                    </label>
                    <label className="filter-check-row">
                      <input
                        type="checkbox"
                        className="gender-check-input"
                        checked={genderFemale}
                        onChange={(e) => setGenderFemale(e.target.checked)}
                      />
                      <span className="custom-check-box">
                        <svg className="check-tick-icon" viewBox="0 0 16 16">
                          <path
                            d="M3.5 8.5L6.5 11.5L12.5 4.5"
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                      <span className="check-label-text">Female</span>
                    </label>
                  </div>
                </div>
              </form>
            </div>
          </aside>

          <main className="directory-main">
            <div className="results-meta-bar">
              <span className="results-text">
                Showing <b>{filteredDoctors.length}</b> of <b>{totalCount}</b> specialist doctors
                {query.trim() && (
                  <span>
                    {' '}
                    matching &quot;<b>{query.trim()}</b>&quot;
                  </span>
                )}
              </span>
            </div>

            {loading ? (
              <LoadingScreen />
            ) : (
              <div className="directory-cards-grid">
                {filteredDoctors.length ? (
                  filteredDoctors.map((d) => (
                    <article key={d.id} className="directory-doctor-card">
                      <header className="doctor-card-top">
                        <div className="doctor-avatar-wrapper">
                          {d.avatar ? (
                            <img
                              src={d.avatar}
                              alt=""
                              className="doctor-avatar-img"
                            />
                          ) : (
                            <div className="doctor-avatar-circle">
                              <svg className="doctor-vector-avatar" viewBox="0 0 64 64" aria-hidden="true">
                                <use href={`#${d.default_avatar}`} />
                              </svg>
                            </div>
                          )}
                        </div>
                        <div className="doctor-primary-meta">
                          <h2 className="doctor-name-heading">
                            <Link to={`/doctors/${d.profile_slug}`} state={{ returnTo }}>{d.full_doctor_title}</Link>
                          </h2>
                          {d.designation && <p className="doctor-designation-text">{d.designation}</p>}
                        </div>
                        <div className="doctor-badge-row">
                          <span className="dept-tag">{d.department?.name || 'General Consultation'}</span>
                          <span className="bmdc-tag">{d.bmdc_display}</span>
                        </div>
                      </header>

                      <div className="doctor-card-middle">
                        <div className="doctor-qual-block">
                          <h3 className="qual-label">
                            <Icon id="ic-stethoscope" />
                            <span>Degrees &amp; Qualifications</span>
                          </h3>
                          <ul className="qual-list">
                            {d.qualifications_list.length ? (
                              d.qualifications_list.map((line, i) => (
                                <li key={i}>{line}</li>
                              ))
                            ) : (
                              <li>MBBS, Specialist Consultant</li>
                            )}
                          </ul>
                        </div>

                        <dl className="doctor-chamber-section">
                          {d.active_room && (
                            <div className="chamber-info-item">
                              <dt>
                                <Icon id="ic-building" />
                                Room No.
                              </dt>
                              <dd>{d.active_room}</dd>
                            </div>
                          )}
                          <div className="chamber-info-item">
                            <dt>
                              <Icon id="ic-user" />
                              Receptionist
                            </dt>
                            <dd>{d.assigned_receptionist_name}</dd>
                          </div>
                          <div className="chamber-info-item">
                            <dt>
                              <Icon id="ic-phone" />
                              Helpline
                            </dt>
                            <dd>
                              <a
                                href={`tel:${d.active_contact || '+88096100016211'}`}
                                className="helpline-link"
                              >
                                {d.active_contact || '+88096100016211'}
                              </a>
                            </dd>
                          </div>
                        </dl>

                        <dl className="doctor-fees-grid">
                          <div className="fee-tile">
                            <dt className="fee-tile-label">1st Visit / New</dt>
                            <dd className="fee-tile-amount">Tk. {Math.round(d.initial_fee)}</dd>
                          </div>
                          <div className="fee-tile">
                            <dt className="fee-tile-label">
                              Follow-up{' '}
                              <span className="fee-tile-window">{d.followup_within_days}d</span>
                            </dt>
                            <dd className="fee-tile-amount">Tk. {Math.round(d.followup_fee)}</dd>
                          </div>
                          <div className="fee-tile">
                            <dt className="fee-tile-label">
                              Report Review{' '}
                              <span className="fee-tile-window">{d.report_within_days}d</span>
                            </dt>
                            <dd className="fee-tile-amount">Tk. {Math.round(d.report_fee)}</dd>
                          </div>
                        </dl>

                        <div className="doctor-schedule-preview">
                          <h3 className="schedule-label">
                            <Icon id="ic-clock" />
                            <span>Appointment Schedule</span>
                          </h3>
                          {d.weekly.length ? (
                            <ul className="schedule-pills-wrap" role="list">
                              {d.weekly.map((sched) => (
                                <li key={sched.id} className="sched-pill">
                                  <span className="sched-day-badge">
                                    {sched.weekday_short.toUpperCase()}
                                  </span>
                                  <span className="sched-time-text">
                                    {sched.start_time_12h} – {sched.end_time_12h}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="sched-pill sched-pill-open">Consultation by Appointment</p>
                          )}
                        </div>
                      </div>

                      <div className="doctor-card-bottom">
                        <Link
                          to={`/doctors/${d.profile_slug}/booking`}
                          state={{ returnTo }}
                          className="button button-primary button-full directory-booking-link"
                        >
                          <span>Make Appointment</span>
                          <Icon id="ic-arrow" className="icon btn-arrow-icon" />
                        </Link>
                      </div>
                    </article>
                  ))
                ) : (
                  <div className="panel empty-state full-grid">
                    <span className="empty-icon">
                      <Icon id="ic-search" />
                    </span>
                    <h3>No doctors found matching your filters</h3>
                    <p>
                      Try adjusting your search query, or clear your department and gender filters.
                    </p>
                    <button type="button" className="button button-outline" onClick={resetAll}>
                      <Icon id="ic-filter" /> Clear All Filters
                    </button>
                  </div>
                )}
              </div>
            )}
          </main>
        </div>
      </div>
    </>
  );
}
