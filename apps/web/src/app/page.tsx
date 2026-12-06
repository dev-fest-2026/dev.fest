import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';

// Placeholder home screen: proves Next.js + MUI + PWA wiring. No features yet.
export default function Home() {
  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <AppBar position="static">
        <Toolbar>
          <Typography variant="h6" component="h1">
            GuideLens
          </Typography>
        </Toolbar>
      </AppBar>
      <Container maxWidth="sm" sx={{ py: 4, flex: 1 }}>
        <Typography variant="h5" component="h2" gutterBottom>
          Intern guidance app
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Project setup is ready. Guided tasks will appear here.
        </Typography>
        <Button variant="contained" startIcon={<PhotoCameraIcon />} disabled fullWidth>
          Start guided task
        </Button>
      </Container>
    </Box>
  );
}
