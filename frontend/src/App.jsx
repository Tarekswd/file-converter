import React, { useState, useCallback, useEffect } from 'react';
import {
  Box,
  Button,
  Container,
  Typography,
  Paper,
  Stack,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Snackbar,
  Alert,
  FormControl,
  InputLabel,
  Select,
  MenuItem
} from '@mui/material';
import { useDropzone } from 'react-dropzone';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import confetti from 'canvas-confetti';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:5000';
const API_CONVERT_URL = `${API_BASE_URL}/api/convert`;
const GRAPHQL_URL = `${API_BASE_URL}/graphql`;

const LOGIN_MUTATION = `
  mutation Login($input: LoginInput!) {
    login(input: $input) {
      accessToken
      user { email plan }
    }
  }
`;

const REGISTER_MUTATION = `
  mutation Register($input: RegisterInput!) {
    register(input: $input) {
      accessToken
      user { email plan }
    }
  }
`;

const ME_QUERY = `
  query Me {
    me { email plan }
  }
`;

// classify file type
function getFileCategory(file) {
  if (!file) return 'none';
  const mime = file.type || '';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'doc' || ext === 'docx') return 'doc';
  if (mime.startsWith('image/')) return 'image';
  if (ext === 'txt') return 'text';
  return 'other';
}

export default function App() {
  const [file, setFile] = useState(null);
  const [targetFormat, setTargetFormat] = useState('pdf');
  const [availableFormats, setAvailableFormats] = useState(['pdf', 'jpeg', 'png', 'webp']);
  const [fileCategory, setFileCategory] = useState('none');
  const [convertStatus, setConvertStatus] = useState('choose'); // choose | converting | done

  const [token, setToken] = useState(localStorage.getItem('uc_token') || '');
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem('uc_user');
    return raw ? JSON.parse(raw) : null;
  });

  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [snack, setSnack] = useState({ open: false, message: '', severity: 'info' });
  const [busy, setBusy] = useState(false);

  // dropzone logic
  const onDrop = useCallback((acceptedFiles) => {
    if (!acceptedFiles.length) return;
    const f = acceptedFiles[0];
    setFile(f);
    setConvertStatus('choose');

    const cat = getFileCategory(f);
    setFileCategory(cat);

    if (cat === 'doc' || cat === 'text') {
      setAvailableFormats(['pdf']);
      setTargetFormat('pdf');
    } else if (cat === 'image') {
      setAvailableFormats(['jpeg', 'png', 'webp']);
      setTargetFormat('jpeg');
    } else {
      setAvailableFormats(['pdf', 'jpeg', 'png', 'webp']);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: false,
    accept: {
      'image/*': [],
      'text/plain': [],
      'application/msword': [],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': []
    }
  });

  // load user from token
  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const res = await fetch(GRAPHQL_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ query: ME_QUERY })
        });
        const json = await res.json();
        if (json.data?.me) {
          setUser(json.data.me);
          localStorage.setItem('uc_user', JSON.stringify(json.data.me));
        } else if (json.errors?.[0]?.extensions?.code === 'UNAUTHENTICATED') {
          handleLogout();
        }
      } catch (e) {
        console.error('me error', e);
      }
    })();
  }, [token]);

  // auth dialog controls
  const openAuthDialog = (mode) => {
    setAuthMode(mode);
    setAuthDialogOpen(true);
  };
  const closeAuthDialog = () => {
    setAuthDialogOpen(false);
    setAuthError('');
  };

  const handleAuthSubmit = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      const query = authMode === 'register' ? REGISTER_MUTATION : LOGIN_MUTATION;
      const variables = {
        input: {
          email: authEmail,
          password: authPassword
        }
      };

      const res = await fetch(GRAPHQL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables })
      });
      const json = await res.json();
      if (json.errors) {
        const { message, extensions } = json.errors[0];
        throw new Error([extensions?.originalError?.message ?? message].flat().join(', '));
      }

      const payload = authMode === 'register' ? json.data.register : json.data.login;
      setToken(payload.accessToken);
      setUser(payload.user);
      localStorage.setItem('uc_token', payload.accessToken);
      localStorage.setItem('uc_user', JSON.stringify(payload.user));

      closeAuthDialog();
      setSnack({ open: true, message: 'Logged in successfully', severity: 'success' });
    } catch (e) {
      setAuthError(e.message || 'Authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    setToken('');
    setUser(null);
    localStorage.removeItem('uc_token');
    localStorage.removeItem('uc_user');
  };

  // convert handler
  const handleConvert = async () => {
    if (!file) {
      setSnack({ open: true, message: 'Choose a file first.', severity: 'warning' });
      return;
    }
    if (!token) {
      setSnack({ open: true, message: 'You must be logged in to convert.', severity: 'warning' });
      return;
    }

    setBusy(true);
    setConvertStatus('converting');

    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('targetFormat', targetFormat);
      // free accounts get a watermark, the backend refuses "paid" for them
      fd.append('mode', user?.plan === 'paid' ? 'paid' : 'free');

      const res = await fetch(API_CONVERT_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd
      });

      if (!res.ok) {
        const { message } = await res.json().catch(() => ({}));
        throw new Error([message || 'Conversion failed'].flat().join(', '));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `converted.${targetFormat}`;
      a.click();
      URL.revokeObjectURL(url);

      // 🎉 confetti
      confetti({
        particleCount: 160,
        spread: 70,
        origin: { y: 0.3 }
      });

      setConvertStatus('done');
      setSnack({ open: true, message: 'Conversion complete!', severity: 'success' });
    } catch (e) {
      console.error(e);
      setConvertStatus('choose');
      setSnack({ open: true, message: e.message || 'Conversion error', severity: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: '#020617',
        color: '#e5e7eb',
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      {/* Top bar */}
      <Box
        sx={{
          px: { xs: 2, md: 4 },
          py: 1.5,
          borderBottom: '1px solid rgba(148,163,184,0.3)',
          position: 'sticky',
          top: 0,
          zIndex: 10,
          bgcolor: 'rgba(15,23,42,0.96)',
          backdropFilter: 'blur(12px)'
        }}
      >
        <Container maxWidth="md">
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            spacing={2}
          >
            <Stack direction="row" spacing={2} alignItems="center">
              <Box
                component="img"
                src="/logo.jpg"
                alt="logo"
                sx={{
                  width: 40,
                  height: 40,
                  borderRadius: 1.5,
                  objectFit: 'cover',
                  boxShadow: '0 0 0 2px rgba(148,163,184,0.5)'
                }}
              />
              <Box>
                <Typography variant="subtitle1" fontWeight="bold">
                  Universal File Converter
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Simple · fast
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={1} alignItems="center">
              {user ? (
                <>
                  <Chip size="small" label="Logged in" color="success" />
                  <Typography
                    variant="body2"
                    sx={{ display: { xs: 'none', sm: 'inline' }, maxWidth: 180 }}
                    noWrap
                  >
                    {user.email}
                  </Typography>
                  <Button size="small" onClick={handleLogout}>
                    Logout
                  </Button>
                </>
              ) : (
                <>
                  <Button size="small" onClick={() => openAuthDialog('login')}>
                    Login
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => openAuthDialog('register')}
                  >
                    Register
                  </Button>
                </>
              )}
            </Stack>
          </Stack>
        </Container>
      </Box>

      {/* Centered main card */}
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: 2,
          py: 4
        }}
      >
        <Container maxWidth="md">
          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
            <Paper
              sx={{
                width: '100%',
                maxWidth: 760,
                p: { xs: 2.5, md: 3 },
                borderRadius: 3,
                bgcolor: '#020818',
                border: '1px solid rgba(148,163,184,0.5)',
                boxShadow: '0 18px 40px rgba(15,23,42,0.9)'
              }}
            >
              <Stack spacing={3}>
                <Box>
                  <Typography variant="h6" fontWeight="bold">
                    Quick Convert
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Upload a file, choose the target format and convert. Free accounts get a small
                    watermark.
                  </Typography>
                </Box>

                {/* Dropzone */}
                <Box
                  {...getRootProps()}
                  sx={{
                    borderRadius: 2.5,
                    border: '1px dashed rgba(148,163,184,0.7)',
                    p: { xs: 3, md: 4 },
                    textAlign: 'center',
                    bgcolor: isDragActive ? '#0b1220' : '#020617',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    '&:hover': {
                      borderColor: '#38bdf8',
                      boxShadow: '0 0 0 1px rgba(56,189,248,0.5)'
                    },
                    minHeight: 220,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 0.5
                  }}
                >
                  <input {...getInputProps()} />
                  <CloudUploadIcon sx={{ fontSize: 46, mb: 1, color: '#e5e7eb' }} />

                  <Typography variant="h4" sx={{ fontWeight: 800, mb: 0.5, color: '#e5e7eb' }}>
                    {convertStatus === 'choose' && 'Click me and choose a file'}
                    {convertStatus === 'converting' && 'Converting... please wait'}
                    {convertStatus === 'done' && 'Done! Click to convert another file'}
                  </Typography>

                  {file && (
                    <Typography variant="body1" sx={{ mt: 0.5, color: '#e5e7eb' }}>
                      Selected: <strong>{file.name}</strong>
                    </Typography>
                  )}

                  {!file && convertStatus === 'choose' && (
                    <Typography variant="body2" sx={{ mt: 0.5, color: '#94a3b8' }}>
                      Drag & drop a file here, or click to browse.
                    </Typography>
                  )}

                  <Typography
                    variant="caption"
                    sx={{ 
                      mt: 1, 
                      textTransform: 'uppercase', 
                      letterSpacing: 0.6,
                      color: '#94a3b8'
                    }}
                  >
                    DOC/DOCX & TXT → PDF · Images → JPEG / PNG / WEBP
                  </Typography>
                </Box>

                {/* Options */}
                <Box>
                  <Typography variant="subtitle2" gutterBottom>
                    Target format
                  </Typography>
                  <FormControl fullWidth size="small">
                    <InputLabel id="format-label">Format</InputLabel>
                    <Select
                      labelId="format-label"
                      value={targetFormat}
                      label="Format"
                      onChange={(e) => setTargetFormat(e.target.value)}
                    >
                      {availableFormats.map((fmt) => (
                        <MenuItem key={fmt} value={fmt}>
                          {fmt.toUpperCase()}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
                    {fileCategory === 'doc' || fileCategory === 'text'
                      ? 'Documents / text → PDF only.'
                      : fileCategory === 'image'
                      ? 'Images → JPEG, PNG or WEBP.'
                      : 'Format options depend on file type.'}
                  </Typography>
                </Box>

                {/* Convert button */}
                <Button
                  variant="contained"
                  size="large"
                  fullWidth
                  disabled={busy || !file}
                  onClick={handleConvert}
                  sx={{
                    mt: 0.5,
                    textTransform: 'none',
                    fontWeight: 600,
                    py: 1.1
                  }}
                >
                  {busy
                    ? 'Converting...'
                    : file
                    ? `Convert "${file.name}"`
                    : 'Choose a file first'}
                </Button>
              </Stack>
            </Paper>
          </Box>
        </Container>
      </Box>

      {/* Auth dialog */}
      <Dialog open={authDialogOpen} onClose={closeAuthDialog} fullWidth maxWidth="xs">
        <DialogTitle>{authMode === 'login' ? 'Login' : 'Create an account'}</DialogTitle>
        <DialogContent sx={{ pt: 1 }}>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Email"
              type="email"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              fullWidth
              size="small"
            />
            <TextField
              label="Password"
              type="password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              fullWidth
              size="small"
            />
            {authError && (
              <Alert variant="outlined" severity="error">
                {authError}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeAuthDialog}>Cancel</Button>
          <Button onClick={handleAuthSubmit} disabled={authLoading}>
            {authMode === 'login' ? 'Login' : 'Register'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar */}
      <Snackbar
        open={snack.open}
        autoHideDuration={4000}
        onClose={() => setSnack({ ...snack, open: false })}
      >
        <Alert
          onClose={() => setSnack({ ...snack, open: false })}
          severity={snack.severity}
          sx={{ width: '100%' }}
        >
          {snack.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}