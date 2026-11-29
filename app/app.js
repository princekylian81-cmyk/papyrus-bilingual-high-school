const API_BASE_URL = window.PAPYRUS_API_BASE_URL?.replace(/\/+$/, '') || window.location.origin;
const listElement = document.getElementById('application-list');
const emailInput = document.getElementById('admin-email');
const passwordInput = document.getElementById('admin-password');
const loginForm = document.getElementById('login-form');
const loginButton = document.getElementById('login-button');
const googleLoginButton = document.getElementById('google-login');
const signoutButton = document.getElementById('signout-button');
const refreshButton = document.getElementById('refresh-button');
const enableNotificationsButton = document.getElementById('enable-notifications');
const banner = document.getElementById('status-banner');
const lastUpdated = document.getElementById('last-updated');
const notificationStatus = document.getElementById('notification-status');
const cardTemplate = document.getElementById('application-card-template');
const filterButtons = [...document.querySelectorAll('.filter-button')];
const countEls = {
  pending: document.getElementById('count-pending'),
  under_review: document.getElementById('count-review'),
  accepted: document.getElementById('count-accepted'),
  rejected: document.getElementById('count-rejected')
};

const statusLabel = {
  pending: 'En attente',
  under_review: 'En examen',
  accepted: 'Validée',
  rejected: 'Refusée'
};
const applicationEndpoint = `${API_BASE_URL}/api/admin/applications`;
const notificationEndpoint = `${API_BASE_URL}/api/admin/notifications`;
const applicationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let activeFilter = 'all';
let applicationsCache = [];
const pendingRegistrationIds = new Set();
let isFetching = false;
let hasLoaded = false;
let notificationController;
let notificationRetryTimeout;
let notificationConnectionState = 'disconnected';
let supabaseClient;
let authSession;

function buildHeaders() {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${authSession?.access_token || ''}`
  };
}

function setBanner(message, type = 'info') {
  banner.textContent = message;
  banner.dataset.type = type;
}

function updateNotificationStatus() {
  const isAuthenticated = Boolean(authSession?.access_token);
  const supportsDesktopNotifications = window.isSecureContext && 'Notification' in window;
  const permission = supportsDesktopNotifications ? window.Notification.permission : 'unsupported';
  const connectionMessage = {
    connecting: 'Connexion aux alertes en temps réel…',
    connected: 'Alertes en temps réel actives.',
    reconnecting: 'Connexion interrompue; nouvelle tentative automatique…',
    disconnected: 'Alertes en temps réel inactives.'
  }[notificationConnectionState];
  const desktopMessage = permission === 'granted'
    ? ' Alertes bureau activées.'
    : permission === 'denied'
      ? ' Alertes bureau bloquées par le navigateur.'
      : permission === 'default'
        ? ' Vous pouvez activer les alertes bureau.'
        : ' Les alertes bureau ne sont pas disponibles ici.';

  enableNotificationsButton.classList.toggle(
    'hidden',
    !isAuthenticated || !supportsDesktopNotifications || permission !== 'default'
  );
  notificationStatus.textContent = isAuthenticated
    ? `${connectionMessage}${desktopMessage}`
    : 'Connectez-vous pour recevoir les alertes en direct.';
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

function formatFee(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return '—';
  return `${new Intl.NumberFormat('fr-FR').format(value)} FCFA`;
}

function methodLabel(method) {
  return {
    'orange-money': 'Orange Money',
    'mtn-momo': 'MTN Mobile Money',
    'bank-transfer': 'Virement bancaire'
  }[method] || 'Paiement déclaré';
}

function formatDateOnly(value) {
  if (!value) return '—';
  const datePart = value instanceof Date
    ? value.toISOString().slice(0, 10)
    : String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return '—';
  const date = new Date(`${datePart}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).format(date);
}

function renderCounters(applications) {
  const totals = { pending: 0, under_review: 0, accepted: 0, rejected: 0 };
  for (const application of applications) {
    if (Object.hasOwn(totals, application.status)) totals[application.status] += 1;
  }

  for (const [status, count] of Object.entries(totals)) {
    countEls[status].textContent = String(count);
  }
  document.getElementById('count-total').textContent = String(applications.length);
}

function appendDetail(container, label, value) {
  const item = document.createElement('div');
  item.className = 'detail-item';
  const caption = document.createElement('span');
  caption.textContent = label;
  const content = document.createElement('strong');
  content.textContent = value || '—';
  item.append(caption, content);
  container.append(item);
}

async function downloadDocument(applicationId, documentInfo, button) {
  button.disabled = true;
  button.textContent = 'Chargement…';
  try {
    const url = `${applicationEndpoint}/${encodeURIComponent(applicationId)}/documents/${encodeURIComponent(documentInfo.id)}`;
    const response = await fetch(url, { headers: buildHeaders(), cache: 'no-store' });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || `Téléchargement impossible (HTTP ${response.status}).`);
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${documentInfo.type.replace(/_/g, '-')}.${extensionFor(documentInfo.mediaType)}`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    button.textContent = 'Téléchargé';
  } catch (error) {
    setBanner(error.message || 'Impossible de récupérer cette pièce jointe.', 'error');
    button.textContent = 'Réessayer';
  } finally {
    button.disabled = false;
  }
}

function extensionFor(mediaType) {
  return {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png'
  }[mediaType] || 'document';
}

function renderApplications() {
  const filtered = applicationsCache.filter((application) => (
    activeFilter === 'all' || application.status === activeFilter
  ));
  listElement.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = '<span class="empty-mark" aria-hidden="true">P</span><strong>Aucun dossier dans cette sélection</strong><span>Les nouvelles candidatures apparaîtront automatiquement ici.</span>';
    listElement.append(empty);
    return;
  }

  for (const application of filtered) {
    const fragment = cardTemplate.content.cloneNode(true);
    const card = fragment.querySelector('.application-card');
    const badge = fragment.querySelector('.status-badge');
    const status = statusLabel[application.status] ? application.status : 'pending';
    const documentList = fragment.querySelector('.document-list');
    const requirementList = fragment.querySelector('.requirement-list');
    const actions = fragment.querySelector('.card-actions');
    const decisionField = fragment.querySelector('[data-decision-note]');
    const paymentState = fragment.querySelector('.payment-state');

    card.dataset.id = application.id;
    fragment.querySelector('.student-name').textContent = application.studentName || 'Élève sans nom';
    fragment.querySelector('.application-reference').textContent = `Dossier · ${String(application.id || '').slice(0, 8).toUpperCase()}`;
    fragment.querySelector('.created-date').textContent = formatDate(application.createdAt);
    badge.textContent = statusLabel[status];
    badge.classList.add(status);

    const details = fragment.querySelector('.application-meta');
    appendDetail(details, 'Date de naissance', formatDateOnly(application.dateOfBirth));
    appendDetail(details, 'Genre', application.gender === 'Female' ? 'Féminin' : application.gender === 'Male' ? 'Masculin' : '—');
    appendDetail(details, 'Classe demandée', window.formatPapyrusClass(application.desiredClass));
    appendDetail(details, 'Parcours', application.educationType);
    appendDetail(details, 'Spécialité', application.specialty);
    appendDetail(details, 'Parent / responsable', application.guardianName);
    appendDetail(details, 'Téléphone du père', application.fatherPhone);
    appendDetail(details, 'Téléphone de la mère', application.motherPhone);
    appendDetail(details, 'Adresse e-mail', application.email);
    appendDetail(details, 'Frais d’inscription', formatFee(application.registrationFee));
    if (status === 'rejected' && application.decisionNote) {
      appendDetail(details, 'Motif du refus', application.decisionNote);
    }

    const requirements = application.requirements?.items || [];
    if (requirements.length === 0) {
      const emptyRequirement = document.createElement('p');
      emptyRequirement.className = 'no-documents';
      emptyRequirement.textContent = 'Exigences indisponibles pour ce dossier.';
      requirementList.append(emptyRequirement);
    } else {
      for (const item of requirements) {
        const row = document.createElement('div');
        row.className = `requirement-item ${item.met ? 'met' : 'missed'}`;
        const label = document.createElement('span');
        label.textContent = item.blocking ? item.label : `${item.label} (information)`;
        const mark = document.createElement('strong');
        mark.textContent = item.met ? 'Conforme' : 'Manquant';
        row.append(label, mark);
        requirementList.append(row);
      }
    }

    const documents = Array.isArray(application.documents) ? application.documents : [];
    if (!documents.length) {
      const emptyDocument = document.createElement('p');
      emptyDocument.className = 'no-documents';
      emptyDocument.textContent = 'Aucune pièce jointe.';
      documentList.append(emptyDocument);
    } else {
      for (const item of documents) {
        const documentRow = document.createElement('div');
        documentRow.className = 'document-row';
        const name = document.createElement('span');
        const humanName = item.type.replace(/_/g, ' ');
        name.textContent = item.photoNumber ? `${humanName} ${item.photoNumber}` : humanName;
        const download = document.createElement('button');
        download.className = 'document-link';
        download.type = 'button';
        download.textContent = 'Télécharger';
        download.addEventListener('click', () => downloadDocument(application.id, item, download));
        documentRow.append(name, download);
        documentList.append(documentRow);
      }
    }

    const reviewButton = fragment.querySelector('[data-action="review"]');
    const acceptButton = fragment.querySelector('[data-action="accept"]');
    const rejectButton = fragment.querySelector('[data-action="reject"]');
    reviewButton.addEventListener('click', () => updateApplicationStatus(application.id, 'under_review', reviewButton));
    acceptButton.addEventListener('click', () => updateApplicationStatus(application.id, 'accepted', acceptButton));
    rejectButton.addEventListener('click', () => {
      const note = decisionField.value.trim();
      if (note.length < 8) {
        setBanner('Indiquez un motif de refus d’au moins 8 caractères. Le parent le verra sur son suivi.', 'error');
        decisionField.focus();
        return;
      }
      updateApplicationStatus(application.id, 'rejected', rejectButton, note);
    });

    if (application.requirements && application.requirements.eligible === false) {
      acceptButton.disabled = true;
      acceptButton.title = 'Les pièces exigées ne sont pas complètes.';
    }

    if (application.paymentStatus === 'declared') {
      paymentState.textContent = `Paiement déclaré par le parent : ${methodLabel(application.paymentMethod)} · ${application.paymentReference || 'référence reçue'}.`;
    } else if (status === 'accepted') {
      paymentState.textContent = `Dossier validé. Le parent peut payer ${formatFee(application.registrationFee)} depuis la page de suivi.`;
    } else {
      paymentState.textContent = 'Le paiement du parent s’ouvrira seulement après validation.';
    }

    if (status === 'accepted' || status === 'rejected') {
      decisionField.closest('.decision-note').classList.add('hidden');
      reviewButton.classList.add('hidden');
      acceptButton.classList.add('hidden');
      rejectButton.classList.add('hidden');
      actions.classList.add('accepted-actions');
    }

    listElement.append(fragment);
  }
}

async function readError(response) {
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) return 'Votre session a expiré. Reconnectez-vous.';
  if (response.status === 403) return payload.error || 'Ce compte n’est pas autorisé à accéder aux dossiers.';
  return payload.error || `Le serveur a répondu avec le code ${response.status}.`;
}

function handleNotificationEvent(message) {
  const lines = message.split(/\r?\n/);
  const eventName = lines.find((line) => line.startsWith('event:'))?.slice(6).trim();
  if (eventName !== 'new-registration') return;

  const data = lines
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  let applicationId;
  try {
    const payload = JSON.parse(data);
    if (typeof payload.applicationId !== 'string' || !applicationIdPattern.test(payload.applicationId)) {
      throw new Error('The notification did not contain a valid application reference.');
    }
    applicationId = payload.applicationId;
  } catch (error) {
    console.error('Ignoring an invalid registration notification.', error);
    return;
  }

  pendingRegistrationIds.add(applicationId);
  const count = pendingRegistrationIds.size;
  setBanner(
    `${count} nouvelle${count > 1 ? 's' : ''} candidature${count > 1 ? 's' : ''} reçue${count > 1 ? 's' : ''}. Actualisez la liste pour l’afficher.`,
    'success'
  );

  if (window.isSecureContext && 'Notification' in window && window.Notification.permission === 'granted') {
    try {
      new window.Notification('Nouvelle candidature Papyrus', {
        body: 'Une nouvelle candidature est disponible dans le secrétariat.'
      });
    } catch (error) {
      console.error('Unable to display a desktop registration notification.', error);
    }
  }
}

async function connectNotificationStream() {
  if (!authSession?.access_token || notificationController) return;
  window.clearTimeout(notificationRetryTimeout);
  notificationRetryTimeout = null;

  const controller = new AbortController();
  notificationController = controller;
  notificationConnectionState = 'connecting';
  updateNotificationStatus();

  try {
    const response = await fetch(notificationEndpoint, {
      headers: {
        ...buildHeaders(),
        Accept: 'text/event-stream'
      },
      cache: 'no-store',
      signal: controller.signal
    });
    if (!response.ok) throw new Error(await readError(response));
    if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) {
      throw new Error('Le serveur n’a pas ouvert le flux de notifications attendu.');
    }

    notificationConnectionState = 'connected';
    updateNotificationStatus();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        let separator = /\r?\n\r?\n/.exec(buffer);
        while (separator) {
          handleNotificationEvent(buffer.slice(0, separator.index));
          buffer = buffer.slice(separator.index + separator[0].length);
          separator = /\r?\n\r?\n/.exec(buffer);
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!controller.signal.aborted) {
      throw new Error('Le flux de notifications s’est terminé.');
    }
  } catch (error) {
    if (error.name !== 'AbortError') {
      notificationConnectionState = 'reconnecting';
      updateNotificationStatus();
      console.error('Registration notification stream disconnected.', error);
    }
  } finally {
    if (notificationController === controller) {
      notificationController = null;
      if (authSession?.access_token && !controller.signal.aborted) {
        notificationRetryTimeout = window.setTimeout(connectNotificationStream, 5000);
      } else {
        notificationConnectionState = 'disconnected';
        updateNotificationStatus();
      }
    }
  }
}

function stopNotificationStream() {
  window.clearTimeout(notificationRetryTimeout);
  notificationRetryTimeout = null;
  const controller = notificationController;
  notificationController = null;
  controller?.abort();
  notificationConnectionState = 'disconnected';
  updateNotificationStatus();
}

async function fetchApplications() {
  if (isFetching || document.hidden) return;
  if (!authSession?.access_token) {
    listElement.innerHTML = '<div class="empty-state"><span class="empty-mark" aria-hidden="true">P</span><strong>Connectez-vous pour consulter les dossiers</strong><span>Utilisez le compte e-mail ou Google autorisé du secrétariat.</span></div>';
    renderCounters([]);
    return;
  }

  isFetching = true;
  refreshButton.disabled = true;
  try {
    const response = await fetch(applicationEndpoint, {
      headers: buildHeaders(),
      cache: 'no-store'
    });
    if (!response.ok) throw new Error(await readError(response));

    const payload = await response.json();
    const nextApplications = Array.isArray(payload.applications) ? payload.applications : [];
    const currentIds = new Set(nextApplications.map((application) => application.id));
    for (const applicationId of pendingRegistrationIds) {
      if (currentIds.has(applicationId)) pendingRegistrationIds.delete(applicationId);
    }
    const previousIds = new Set(applicationsCache.map((application) => application.id));
    const previousPayments = new Map(applicationsCache.map((application) => [application.id, application.paymentStatus]));
    const newCount = hasLoaded
      ? nextApplications.filter((application) => !previousIds.has(application.id)).length
      : 0;
    const paidCount = hasLoaded
      ? nextApplications.filter((application) => application.paymentStatus === 'declared' && previousPayments.get(application.id) !== 'declared').length
      : 0;
    applicationsCache = nextApplications;
    hasLoaded = true;

    renderCounters(applicationsCache);
    renderApplications();
    lastUpdated.textContent = `Mis à jour à ${new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date())}`;
    if (newCount > 0) {
      setBanner(`${newCount} nouvelle${newCount > 1 ? 's' : ''} candidature${newCount > 1 ? 's' : ''} reçue${newCount > 1 ? 's' : ''}.`, 'success');
    } else if (paidCount > 0) {
      setBanner(`${paidCount} paiement${paidCount > 1 ? 's' : ''} déclaré${paidCount > 1 ? 's' : ''} par ${paidCount > 1 ? 'des parents' : 'un parent'}.`, 'success');
    } else if (pendingRegistrationIds.size > 0) {
      setBanner('Une nouvelle candidature signalée ne figure pas dans la liste reçue. Actualisez à nouveau pour vérifier.', 'info');
    } else {
      setBanner(`${applicationsCache.length} dossier${applicationsCache.length > 1 ? 's' : ''} actualisé${applicationsCache.length > 1 ? 's' : ''}.`, 'success');
    }
  } catch (error) {
    setBanner(error.message || 'Impossible de joindre le serveur des candidatures.', 'error');
    if (!hasLoaded) {
      listElement.innerHTML = '<div class="empty-state"><span class="empty-mark" aria-hidden="true">!</span><strong>Connexion impossible</strong><span>Vérifiez votre accès réseau et le jeton administrateur, puis actualisez.</span></div>';
    }
  } finally {
    isFetching = false;
    refreshButton.disabled = false;
  }
}

async function updateApplicationStatus(applicationId, nextStatus, button, decisionNote) {
  button.disabled = true;
  try {
    const response = await fetch(`${applicationEndpoint}/${encodeURIComponent(applicationId)}/status`, {
      method: 'PATCH',
      headers: {
        ...buildHeaders(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ status: nextStatus, decisionNote })
    });
    if (!response.ok) throw new Error(await readError(response));
    setBanner(`Le dossier a été marqué « ${statusLabel[nextStatus].toLowerCase()} ».`, 'success');
    await fetchApplications();
  } catch (error) {
    setBanner(error.message || 'La mise à jour du dossier a échoué.', 'error');
  } finally {
    button.disabled = false;
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!supabaseClient) {
    setBanner('Le service de connexion n’est pas configuré. Contactez l’administrateur.', 'error');
    return;
  }
  loginButton.disabled = true;
  try {
    const { error } = await supabaseClient.auth.signInWithPassword({
      email: emailInput.value.trim(),
      password: passwordInput.value
    });
    if (error) throw error;
    passwordInput.value = '';
  } catch (error) {
    setBanner(error.message || 'Connexion impossible. Vérifiez votre adresse e-mail et votre mot de passe.', 'error');
  } finally {
    loginButton.disabled = false;
  }
});

googleLoginButton.addEventListener('click', async () => {
  if (!supabaseClient) {
    setBanner('Le service de connexion n’est pas configuré. Contactez l’administrateur.', 'error');
    return;
  }
  googleLoginButton.disabled = true;
  try {
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/app/` }
    });
    if (error) throw error;
  } catch (error) {
    setBanner(error.message || 'Connexion avec Google impossible.', 'error');
    googleLoginButton.disabled = false;
  }
});

signoutButton.addEventListener('click', async () => {
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
  } catch (error) {
    setBanner(error.message || 'La déconnexion a échoué.', 'error');
  }
});

function updateAuthControls(session) {
  loginForm.classList.toggle('is-authenticated', Boolean(session));
  emailInput.disabled = Boolean(session);
  passwordInput.disabled = Boolean(session);
  loginButton.disabled = Boolean(session);
  googleLoginButton.classList.toggle('hidden', Boolean(session));
  signoutButton.classList.toggle('hidden', !session);
  updateNotificationStatus();
}

function clearAuthenticatedData() {
  applicationsCache = [];
  pendingRegistrationIds.clear();
  hasLoaded = false;
  renderCounters([]);
  listElement.innerHTML = '<div class="empty-state"><span class="empty-mark" aria-hidden="true">P</span><strong>Session fermée</strong><span>Connectez-vous avec le compte e-mail ou Google autorisé du secrétariat.</span></div>';
  lastUpdated.textContent = 'En attente de connexion';
  setBanner('Connectez-vous pour consulter les candidatures.', 'info');
}

async function initializeAuth() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/config`, { cache: 'no-store' });
    if (!response.ok) throw new Error(await readError(response));
    const { supabaseUrl, supabaseAnonKey } = await response.json();
    if (!window.supabase?.createClient || !supabaseUrl || !supabaseAnonKey) {
      throw new Error('La bibliothèque ou la configuration Supabase est manquante.');
    }

    supabaseClient = window.supabase.createClient(supabaseUrl, supabaseAnonKey);
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    authSession = data.session;
    updateAuthControls(authSession);
    if (authSession) {
      fetchApplications();
      connectNotificationStream();
    }
    else clearAuthenticatedData();

    supabaseClient.auth.onAuthStateChange((event, session) => {
      const wasAuthenticated = Boolean(authSession);
      const previousToken = authSession?.access_token;
      authSession = session;
      updateAuthControls(session);
      if (session) {
        if (!wasAuthenticated || event === 'SIGNED_IN') fetchApplications();
        if (session.access_token !== previousToken) stopNotificationStream();
        connectNotificationStream();
      } else if (wasAuthenticated) {
        stopNotificationStream();
        clearAuthenticatedData();
      }
    });
  } catch (error) {
    authSession = null;
    stopNotificationStream();
    updateAuthControls(null);
    setBanner(error.message || 'Impossible de préparer la connexion au secrétariat.', 'error');
    listElement.innerHTML = '<div class="empty-state"><span class="empty-mark" aria-hidden="true">!</span><strong>Connexion indisponible</strong><span>Vérifiez la configuration Supabase du serveur puis actualisez.</span></div>';
  }
}

refreshButton.addEventListener('click', () => fetchApplications());

enableNotificationsButton.addEventListener('click', async () => {
  if (!window.isSecureContext || !('Notification' in window)) {
    setBanner('Les alertes bureau ne sont pas disponibles dans ce navigateur ou contexte.', 'error');
    return;
  }

  enableNotificationsButton.disabled = true;
  try {
    const permission = await window.Notification.requestPermission();
    updateNotificationStatus();
    if (permission === 'granted') {
      setBanner('Les alertes bureau sont activées. Les alertes dans l’application restent disponibles.', 'success');
    } else {
      setBanner('Autorisation refusée. Les alertes resteront visibles dans l’application.', 'info');
    }
  } catch (error) {
    setBanner(error.message || 'Impossible de demander l’autorisation des alertes bureau.', 'error');
  } finally {
    enableNotificationsButton.disabled = false;
  }
});

for (const button of filterButtons) {
  button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    filterButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle('is-active', selected);
      item.setAttribute('aria-pressed', String(selected));
    });
    renderApplications();
  });
}

initializeAuth();
