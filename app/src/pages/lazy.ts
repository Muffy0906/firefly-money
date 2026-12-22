/* The pages most visits never open (with the search's answers and the map of purchases), bundled as one file that the router
   fetches the first time one of them is needed (or in the background a few seconds after the first page, so they also work offline). Each registers its view in VIEWS. */
import './settings';
import './year';
import '../features/ask';
import '../features/map';
import './rules';
import './cleanup';
import './timeline';
import './review';
import './reconcile';
