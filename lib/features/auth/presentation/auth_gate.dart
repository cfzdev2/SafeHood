import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../../../app/app_shell.dart';
import '../../profile/data/user_profile_service.dart';
import '../../profile/domain/app_user.dart';
import '../../profile/presentation/account_setup_screen.dart';
import '../data/auth_service.dart';
import 'login_screen.dart';
import 'email_verification_screen.dart';

class AuthGate extends StatefulWidget {
  const AuthGate({super.key});

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  final _authService = AuthService();
  late final _userChanges = _authService.userChanges;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: _userChanges,
      builder: (context, authSnapshot) {
        if (authSnapshot.connectionState == ConnectionState.waiting) {
          return const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          );
        }

        final firebaseUser = authSnapshot.data;
        if (firebaseUser == null) return const LoginScreen();
        if (!firebaseUser.emailVerified) {
          return EmailVerificationScreen(email: firebaseUser.email ?? '');
        }

        return _ProfileGate(
          key: ValueKey(firebaseUser.uid),
          uid: firebaseUser.uid,
          onSignOut: () =>
              _authService.logout(cleanupTimeout: const Duration(seconds: 3)),
        );
      },
    );
  }
}

class _ProfileGate extends StatefulWidget {
  const _ProfileGate({
    super.key,
    required this.uid,
    required this.onSignOut,
  });

  final String uid;
  final Future<void> Function() onSignOut;

  @override
  State<_ProfileGate> createState() => _ProfileGateState();
}

class _ProfileGateState extends State<_ProfileGate> {
  final _service = UserProfileService();
  StreamSubscription<AppUser?>? _subscription;
  Timer? _deadline;
  AppUser? _profile;
  bool _receivedProfile = false;
  bool _loadFailed = false;

  @override
  void initState() {
    super.initState();
    _listen();
  }

  void _listen() {
    _deadline?.cancel();
    unawaited(_subscription?.cancel());
    _deadline = Timer(const Duration(seconds: 12), _showLoadFailure);
    _subscription = _service.watchProfile(widget.uid).listen((profile) {
      _deadline?.cancel();
      if (!mounted) return;
      setState(() {
        _receivedProfile = true;
        _loadFailed = false;
        _profile = profile;
      });
    }, onError: (Object _) {
      _deadline?.cancel();
      _showLoadFailure();
    }, onDone: () {
      _deadline?.cancel();
      _showLoadFailure();
    });
  }

  void _showLoadFailure() {
    if (mounted) setState(() => _loadFailed = true);
  }

  void _retry() {
    setState(() {
      _loadFailed = false;
      _receivedProfile = false;
    });
    _listen();
  }

  @override
  void dispose() {
    _deadline?.cancel();
    unawaited(_subscription?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_loadFailed || !_receivedProfile) {
      return ProfileConnectionScreen(
        loadFailed: _loadFailed,
        onRetry: _retry,
        onSignOut: widget.onSignOut,
      );
    }
    final profile = _profile;
    return profile == null
        ? const AccountSetupScreen(isOnboarding: true)
        : AppShell(currentUser: profile);
  }
}

class ProfileConnectionScreen extends StatefulWidget {
  const ProfileConnectionScreen({
    super.key,
    this.loadFailed = false,
    this.onRetry,
    required this.onSignOut,
  });

  final bool loadFailed;
  final VoidCallback? onRetry;
  final Future<void> Function() onSignOut;

  @override
  State<ProfileConnectionScreen> createState() =>
      _ProfileConnectionScreenState();
}

class _ProfileConnectionScreenState extends State<ProfileConnectionScreen> {
  bool _signingOut = false;

  Future<void> _signOut() async {
    if (_signingOut) return;
    setState(() => _signingOut = true);
    try {
      await widget.onSignOut();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Nie udało się wylogować. Spróbuj ponownie.'),
        ),
      );
    } finally {
      if (mounted) setState(() => _signingOut = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (!widget.loadFailed) ...[
                  const CircularProgressIndicator(),
                  const SizedBox(height: 20),
                ],
                Text(
                  widget.loadFailed
                      ? 'Nie udało się wczytać profilu.'
                      : 'Łączenie z profilem...',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  widget.loadFailed
                      ? 'Sprawdź połączenie i spróbuj ponownie.'
                      : 'Czekam na dane Twojego konta.',
                  textAlign: TextAlign.center,
                ),
                if (widget.loadFailed && widget.onRetry != null)
                  FilledButton(
                    onPressed: _signingOut ? null : widget.onRetry,
                    child: const Text('Spróbuj ponownie'),
                  ),
                const SizedBox(height: 12),
                TextButton(
                  onPressed: _signingOut ? null : _signOut,
                  child: Text(
                    _signingOut ? 'Wylogowuję…' : 'Zaloguj się ponownie',
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
