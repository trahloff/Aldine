#!/usr/bin/perl
# Runs one program under a Linux Landlock policy: it and everything it starts
# can open only the paths named here.
#
#   perl sandbox.pl --arch x64|arm64 [--read PATH]... [--write PATH]... -- PROGRAM ARG...
#
#   --read   read files, list folders, run programs, at and below PATH
#   --write  read, create, change and delete files and folders at and below
#            PATH; never run a program from there, and never create a symbolic link, a
#            socket or a FIFO: the service reads these folders afterwards,
#            unconfined, and must find nothing there but files
#
# Everything else is refused by the kernel, TCP (Landlock ABI 4) and signals
# to processes outside (ABI 6) included. A --read path that does not exist is
# skipped; any other failure ends with exit code 125 and PROGRAM is not run.
#
# Perl because TeX Live needs it anyway: no compiler in the image, no module
# beyond the language itself. The Landlock numbers are the same on every
# architecture, prctl's and openat's are not.
use strict;
use warnings;

my %NR = (x64 => { prctl => 157, openat => 257 }, arm64 => { prctl => 167, openat => 56 });
my ($CREATE_RULESET, $ADD_RULE, $RESTRICT_SELF) = (444, 445, 446);
my $O_PATH_CLOEXEC = 0x200000 | 0x80000;

# Filesystem rights, by the bit the kernel gives them.
my %FS = (
  execute => 1 << 0, write_file => 1 << 1, read_file => 1 << 2, read_dir => 1 << 3,
  remove_dir => 1 << 4, remove_file => 1 << 5, make_char => 1 << 6, make_dir => 1 << 7,
  make_reg => 1 << 8, make_sock => 1 << 9, make_fifo => 1 << 10, make_block => 1 << 11,
  make_sym => 1 << 12, refer => 1 << 13, truncate => 1 << 14, ioctl_dev => 1 << 15,
);
sub rights { my $m = 0; $m |= $FS{$_} for @_; return $m }
my $READ = rights(qw(execute read_file read_dir));
my $WRITE = rights(qw(read_file read_dir write_file truncate make_reg make_dir remove_file remove_dir refer ioctl_dev));
# What a rule on something that is not a folder may name; more is EINVAL.
my $FILE_ONLY = rights(qw(execute write_file read_file truncate ioctl_dev));

sub fail { print STDERR "Aldine sandbox: $_[0]\n"; exit 125 }

my ($arch, @rules);
while (@ARGV) {
  my $a = shift @ARGV;
  last if $a eq '--';
  fail("$a needs a value") unless @ARGV;
  my $v = shift @ARGV;
  if ($a eq '--arch') { $arch = $v }
  elsif ($a eq '--read') { push @rules, [$v, $READ, 1] }
  elsif ($a eq '--write') { push @rules, [$v, $WRITE, 0] }
  else { fail("unknown option $a") }
}
if ($arch && $arch eq 'abi') {    # --arch abi: print the kernel's Landlock version, 0 without it
  my $v = syscall($CREATE_RULESET, 0, 0, 1);
  print $v < 0 ? 0 : $v, "\n";
  exit 0;
}
fail('no program') unless @ARGV;
my $nr = $NR{$arch // ''} or fail('not available on this processor');

my $abi = syscall($CREATE_RULESET, 0, 0, 1);
fail("no Landlock in this kernel or container ($!)") if $abi < 1;

my $handled = (1 << 13) - 1;
$handled |= $FS{refer} if $abi >= 2;
$handled |= $FS{truncate} if $abi >= 3;
$handled |= $FS{ioctl_dev} if $abi >= 5;
my $attr = pack('Q', $handled);
$attr .= pack('Q', 3) if $abi >= 4;    # TCP bind and connect
$attr .= pack('Q', 3) if $abi >= 6;    # abstract unix sockets and signals
my $ruleset = syscall($CREATE_RULESET, $attr, length $attr, 0);
fail("cannot create the policy: $!") if $ruleset < 0;

for my $rule (@rules) {
  my ($path, $allow, $optional) = @$rule;
  my $fd = syscall($nr->{openat}, -100, "$path", $O_PATH_CLOEXEC, 0);
  if ($fd < 0) {
    next if $optional;
    fail("cannot open $path: $!");
  }
  $allow &= $FILE_ONLY unless -d $path;
  my $beneath = pack('Ql', $allow & $handled, $fd);
  syscall($ADD_RULE, $ruleset, 1, $beneath, 0) == 0 or fail("cannot allow $path: $!");
}

syscall($nr->{prctl}, 38, 1, 0, 0, 0) == 0 or fail("cannot set no_new_privs: $!");
syscall($RESTRICT_SELF, $ruleset, 0) == 0 or fail("cannot apply the policy: $!");
{ no warnings 'exec'; exec { $ARGV[0] } @ARGV; }
fail("cannot run $ARGV[0]: $!");
