import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPostJson, apiPutJson } from '../../api/client';
import { getAuthSession } from '../../api/auth';
import { getRoleLabel } from '../../config/userRoles';
import styles from './AdminClients.module.css';

type Tenant = 'laska' | 'olgatorg';
type ClientRole = 'agent' | 'supervisor' | 'manager' | 'brand_manager';
type Client = {
  id: number; username: string; tenant: Tenant; role: ClientRole | 'admin';
  representative: string; department: string; departments: string[]; brands: string[];
  enabled: boolean; configured: boolean; protected: boolean;
};
type Draft = {
  id?: number; username: string; tenant: Tenant; role: ClientRole;
  representative: string; department: string; departments: string; brands: string;
  password: string; enabled: boolean;
};
const endpoint = '/api/admin/clients';
const tenants: Record<Tenant, string> = { laska: 'Ласка', olgatorg: 'Олга-Торг' };
const roles: ClientRole[] = ['agent', 'supervisor', 'manager', 'brand_manager'];
const emptyDraft = (tenant: Tenant): Draft => ({
  username: '', tenant, role: 'agent', representative: '', department: '',
  departments: '', brands: '', password: '', enabled: true,
});
const splitValues = (value: string) => [...new Set(value.split(',').map(s => s.trim()).filter(Boolean))];

export default function AdminClients() {
  const isAdmin = getAuthSession()?.user.role === 'admin';
  const [filter, setFilter] = useState('');
  const [company, setCompany] = useState<Tenant | ''>('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const query = useQuery({
    queryKey: ['admin-clients'],
    queryFn: ({ signal }) => apiGet<{ clients: Client[] }>(endpoint, { authenticated: true, forceRefresh: true, signal }),
    enabled: isAdmin,
    retry: false,
  });
  if (!isAdmin) return null;
  const clients = query.data?.clients ?? [];
  const visible = clients.filter(c => (!company || c.tenant === company)
    && `${c.username} ${c.representative}`.toLocaleLowerCase('uk-UA').includes(filter.trim().toLocaleLowerCase('uk-UA')));
  const open = (client?: Client) => {
    setMessage('');
    setError('');
    if (client?.protected) return;
    setDraft(client ? {
      id: client.id, username: client.username, tenant: client.tenant,
      role: roles.includes(client.role as ClientRole) ? client.role as ClientRole : 'agent',
      representative: client.representative, department: client.department,
      departments: client.departments.join(', '), brands: client.brands.join(', '),
      enabled: client.enabled, password: '',
    } : emptyDraft(company || 'laska'));
  };
  const update = <K extends keyof Draft,>(key: K, value: Draft[K]) => {
    setDraft(prev => prev ? { ...prev, [key]: value } : prev);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setError('');
    try {
      const { id, username, tenant, role, representative, department, departments, brands, password, enabled } = draft;
      const profile = {
        role, representative: representative.trim(), department: department.trim(),
        departments: splitValues(departments), brands: splitValues(brands), enabled,
      };
      if (id != null) {
        await apiPutJson(`${endpoint}/${tenant}/${id}`, { ...profile, ...(password ? { password } : {}) }, { authenticated: true });
      } else {
        await apiPostJson(endpoint, { ...profile, tenant, username: username.trim(), password }, { authenticated: true });
      }
      setDraft(null);
      setMessage(enabled ? 'Доступ збережено.' : 'Доступ заблоковано. Наступний онлайн-запит буде відхилено.');
      await query.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не вдалося зберегти клієнта.');
    } finally { setSaving(false); }
  };
  return (
    <main className={styles.page}>
      <header className={styles.header}><div><h1>Клієнти</h1><p>Управління обліковими записами SODA</p></div>
        <button type="button" className={styles.primary} onClick={() => open()}>+ Додати клієнта</button></header>
      <p className={styles.note}>Паролі не відображаються. Вимкнення доступу або зміна профілю відкликає активні онлайн-сесії.</p>
      <div className={styles.filters}>
        <input aria-label="Пошук клієнта" placeholder="Логін або ім’я" value={filter} onChange={e => setFilter(e.target.value)} />
        <select aria-label="Компанія" value={company} onChange={e => setCompany(e.target.value as Tenant | '')}>
          <option value="">Усі компанії</option>
          {Object.entries(tenants).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching}>Оновити</button>
      </div>
      {message && <p role="status" className={styles.message}>{message}</p>}
      {query.isPending && <p>Завантаження клієнтів…</p>}
      {query.isError && <p role="alert" className={styles.error}>Не вдалося отримати список клієнтів. Повторіть спробу.</p>}
      {!query.isPending && !query.isError && <p className={styles.note}>Клієнтів: {visible.length}</p>}
      <div className={styles.list}>
        {visible.map(c => <article key={`${c.tenant}:${c.id}`} className={styles.item}>
          <div className={styles.identity}><strong>{c.representative || c.username}</strong><small>{c.username}</small>
            <small>{tenants[c.tenant]} · {roles.includes(c.role as ClientRole) || c.role === 'admin' ? getRoleLabel(c.role) : 'Не налаштовано'}{c.department && ` · ${c.department}`}</small></div>
          <span className={styles.status} data-enabled={c.enabled}>{!c.configured ? 'Не налаштовано' : c.enabled ? 'Активний' : 'Заблокований'}</span>
          {c.protected ? <span className={styles.note}>Захищений запис</span> : <button type="button" onClick={() => open(c)}>Редагувати</button>}
        </article>)}
      </div>
      {draft && <div className={styles.overlay}>
        <form className={styles.dialog} onSubmit={save} role="dialog" aria-modal="true" aria-label={draft.id == null ? 'Новий клієнт' : 'Редагувати клієнта'}>
          <h2>{draft.id == null ? 'Новий клієнт' : 'Редагувати клієнта'}</h2>
          <label>Компанія<select value={draft.tenant} disabled={draft.id != null} onChange={e => update('tenant', e.target.value as Tenant)}>
            {Object.entries(tenants).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Логін / email<input required minLength={3} maxLength={160} value={draft.username} disabled={draft.id != null} autoComplete="off" onChange={e => update('username', e.target.value)} /></label>
          <label>Роль<select value={draft.role} onChange={e => update('role', e.target.value as ClientRole)}>{roles.map(r => <option key={r} value={r}>{getRoleLabel(r)}</option>)}</select></label>
          <label>Ім’я (як у довіднику торгових)<input required maxLength={160} value={draft.representative} onChange={e => update('representative', e.target.value)} /></label>
          {draft.role === 'agent' && <label>Відділ<input required maxLength={160} value={draft.department} onChange={e => update('department', e.target.value)} /></label>}
          {draft.role === 'supervisor' && <label>Відділи (через кому)<input required value={draft.departments} onChange={e => update('departments', e.target.value)} /></label>}
          {draft.role === 'brand_manager' && <label>Бренди (через кому)<input required value={draft.brands} onChange={e => update('brands', e.target.value)} /></label>}
          <label>{draft.id == null ? 'Пароль' : 'Новий пароль (необов’язково)'}<input type="password" autoComplete="new-password" required={draft.id == null} minLength={8} maxLength={72} value={draft.password} onChange={e => update('password', e.target.value)} /></label>
          {draft.id != null && <p className={styles.note}>Залиш порожнім, щоб зберегти поточний пароль.</p>}
          <label className={styles.check}><input type="checkbox" checked={draft.enabled} onChange={e => update('enabled', e.target.checked)} /> Доступ дозволено</label>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <div className={styles.actions}><button type="button" disabled={saving} onClick={() => setDraft(null)}>Скасувати</button>
            <button type="submit" className={styles.primary} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти'}</button></div>
        </form>
      </div>}
    </main>
  );
}
