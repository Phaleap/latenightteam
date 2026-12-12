// One entry per crew member. Drives the crew cards' links, the detail view text,
// and where each person's "station" sits around the moon (angle, radians, measured
// around the moon's vertical axis; 0 = facing the camera's starting side).
//
// `about`, `focus` and `toolkit` are placeholder text: replace them with the real details.
export const CREW = [
  {
    id: 'minh',
    name: 'Minh Phaleap',
    role: 'Team Leader',
    photo: 'assets/team/minh.png',
    angle: 0.95,
    about: 'Leads Team Late Night: sets the direction, keeps every project on track and decides what ships.',
    focus: 'Planning, client communication and reviewing the work before it goes out.',
    toolkit: ['Project planning', 'Product direction', 'Code review', 'Client relations'],
  },
  {
    id: 'hov',
    name: 'Ing Bunhov',
    role: 'Systems Specialist',
    photo: 'assets/team/hov.png',
    angle: 2.1,
    about: 'Designs the systems behind our work: servers, data and the infrastructure that keeps them running.',
    focus: 'Architecture, deployments and making sure everything stays fast and secure.',
    toolkit: ['System design', 'Databases', 'Networking', 'Deployment'],
  },
  {
    id: 'ram',
    name: 'Ron Ram',
    role: 'Full-Stack Developer',
    photo: 'assets/team/ram.png',
    angle: -2.55,
    about: 'Builds apps and websites end to end, from the interface people see to the code behind it.',
    focus: 'Front-end interfaces, APIs and turning designs into working products.',
    toolkit: ['JavaScript', 'Front-end', 'APIs', 'Databases'],
  },
  {
    id: 'kruy',
    name: 'Kim Kruy',
    role: 'Team Assistant',
    photo: 'assets/team/kruy.png',
    angle: -1.45,
    about: 'Keeps the team organised: schedules, client contact and every detail in between.',
    focus: 'Coordination, documentation and supporting the team on every project.',
    toolkit: ['Coordination', 'Documentation', 'Scheduling', 'Support'],
  },
];
